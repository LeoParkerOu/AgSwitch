#!/usr/bin/env python3

import argparse
import json
import sqlite3
import sys
from pathlib import Path
from typing import Any


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Look up raw conversation history from vs-plugin SQLite storage."
    )
    parser.add_argument("--session", help="Path to a JSON session file with dbPath and windowId.")
    parser.add_argument("--db", help="Path to vs-plugin.sqlite.")
    parser.add_argument("--window", help="Window id to query.")
    parser.add_argument(
        "--mode",
        choices=["json", "brief", "full"],
        default="json",
        help="Output format.",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=50,
        help="Maximum messages to return for non-range queries.",
    )

    query_group = parser.add_mutually_exclusive_group(required=True)
    query_group.add_argument("--messages", help="Message range in start:end format.")
    query_group.add_argument("--ids", help="Comma-separated message ids.")
    query_group.add_argument("--file", help="File path to match in attachments or message content.")

    args = parser.parse_args()
    db_path, window_id = resolve_context(args)
    args.db = db_path
    args.window = window_id
    return args


def resolve_context(args: argparse.Namespace) -> tuple[str, str]:
    db_path = args.db
    window_id = args.window

    if args.session:
        session_path = Path(args.session)
        if not session_path.exists():
            raise SystemExit(f"Session file not found: {session_path}")
        payload = json.loads(session_path.read_text(encoding="utf-8"))
        db_path = db_path or payload.get("dbPath")
        window_id = window_id or payload.get("windowId")

    if not db_path:
        raise SystemExit("Missing database path. Use --db or --session.")
    if not window_id:
        raise SystemExit("Missing window id. Use --window or --session.")

    return str(db_path), str(window_id)


def connect(db_path: str) -> sqlite3.Connection:
    connection = sqlite3.connect(db_path)
    connection.row_factory = sqlite3.Row
    return connection


def query_messages(connection: sqlite3.Connection, args: argparse.Namespace) -> list[dict[str, Any]]:
    if args.messages:
        start_id, end_id = parse_range(args.messages)
        rows = connection.execute(
            """
            SELECT id, window_id, role, kind, content, timestamp, instance_id, meta_json
            FROM messages
            WHERE window_id = ? AND id BETWEEN ? AND ?
            ORDER BY id ASC
            """,
            (args.window, start_id, end_id),
        ).fetchall()
        return [map_message_row(row) for row in rows]

    if args.ids:
        ids = parse_ids(args.ids)
        if not ids:
            return []
        placeholders = ",".join("?" for _ in ids)
        rows = connection.execute(
            f"""
            SELECT id, window_id, role, kind, content, timestamp, instance_id, meta_json
            FROM messages
            WHERE window_id = ? AND id IN ({placeholders})
            ORDER BY id ASC
            """,
            (args.window, *ids),
        ).fetchall()
        return [map_message_row(row) for row in rows]

    target_file = str(args.file)
    rows = connection.execute(
        """
        SELECT id, window_id, role, kind, content, timestamp, instance_id, meta_json
        FROM messages
        WHERE window_id = ?
        ORDER BY id ASC
        """,
        (args.window,),
    ).fetchall()

    matches: list[dict[str, Any]] = []
    for row in rows:
      message = map_message_row(row)
      hit_reasons: list[str] = []
      if target_file in message["content"]:
          hit_reasons.append("content")
      if any(path == target_file for path in message["attachments"]):
          hit_reasons.append("attachment")
      if hit_reasons:
          message["matchReasons"] = hit_reasons
          matches.append(message)

    return matches[: max(1, args.limit)]


def map_message_row(row: sqlite3.Row) -> dict[str, Any]:
    meta = json.loads(row["meta_json"]) if row["meta_json"] else None
    attachments = extract_attachment_paths(meta)
    return {
        "id": row["id"],
        "windowId": row["window_id"],
        "role": row["role"],
        "kind": row["kind"],
        "content": row["content"],
        "timestamp": row["timestamp"],
        "instanceId": row["instance_id"],
        "attachments": attachments,
    }


def extract_attachment_paths(meta: Any) -> list[str]:
    if not isinstance(meta, dict):
        return []
    attachments = meta.get("attachments")
    if not isinstance(attachments, list):
        return []
    result: list[str] = []
    for attachment in attachments:
        if isinstance(attachment, dict):
            path = attachment.get("path")
            if isinstance(path, str) and path.strip():
                result.append(path.strip())
    return result


def parse_range(value: str) -> tuple[int, int]:
    if ":" not in value:
        raise SystemExit("Invalid range. Use start:end.")
    start_raw, end_raw = value.split(":", 1)
    try:
        start_id = int(start_raw)
        end_id = int(end_raw)
    except ValueError as error:
        raise SystemExit(f"Invalid range: {value}") from error
    if start_id <= 0 or end_id <= 0 or end_id < start_id:
        raise SystemExit(f"Invalid range: {value}")
    return start_id, end_id


def parse_ids(value: str) -> list[int]:
    ids: list[int] = []
    for raw in value.split(","):
        item = raw.strip()
        if not item:
            continue
        try:
            message_id = int(item)
        except ValueError as error:
            raise SystemExit(f"Invalid message id: {item}") from error
        if message_id <= 0:
            raise SystemExit(f"Invalid message id: {item}")
        ids.append(message_id)
    return ids


def build_payload(args: argparse.Namespace, messages: list[dict[str, Any]]) -> dict[str, Any]:
    query: dict[str, Any]
    if args.messages:
        start_id, end_id = parse_range(args.messages)
        query = {"type": "messages", "start": start_id, "end": end_id}
    elif args.ids:
        query = {"type": "ids", "ids": parse_ids(args.ids)}
    else:
        query = {"type": "file", "file": args.file}

    return {
        "windowId": args.window,
        "dbPath": args.db,
        "query": query,
        "count": len(messages),
        "messages": messages,
    }


def render_brief(payload: dict[str, Any]) -> str:
    lines = [f"window: {payload['windowId']}", f"count: {payload['count']}"]
    for message in payload["messages"]:
        line = f"{message['id']} | {message['role']} | {truncate(message['content'], 120)}"
        if message["attachments"]:
            line += f" | attachments: {', '.join(message['attachments'])}"
        if "matchReasons" in message:
            line += f" | match: {', '.join(message['matchReasons'])}"
        lines.append(line)
    return "\n".join(lines)


def render_full(payload: dict[str, Any]) -> str:
    lines = [f"window: {payload['windowId']}", f"count: {payload['count']}"]
    for message in payload["messages"]:
        lines.append("")
        lines.append(f"message {message['id']} | role={message['role']} | kind={message['kind']}")
        lines.append(f"time: {message['timestamp']}")
        if message["instanceId"]:
            lines.append(f"instance: {message['instanceId']}")
        if message["attachments"]:
            lines.append(f"attachments: {', '.join(message['attachments'])}")
        if "matchReasons" in message:
            lines.append(f"match: {', '.join(message['matchReasons'])}")
        lines.append(message["content"])
    return "\n".join(lines)


def truncate(value: str, limit: int) -> str:
    if len(value) <= limit:
        return value
    return value[: limit - 1] + "…"


def main() -> int:
    args = parse_args()
    connection = connect(args.db)
    try:
        messages = query_messages(connection, args)
    finally:
        connection.close()

    payload = build_payload(args, messages)

    if args.mode == "json":
        print(json.dumps(payload, ensure_ascii=False, indent=2))
    elif args.mode == "brief":
        print(render_brief(payload))
    else:
        print(render_full(payload))

    return 0


if __name__ == "__main__":
    sys.exit(main())
