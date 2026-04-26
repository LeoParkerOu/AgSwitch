export type AccountCredentialKind = "token"
export type AccountConnectionKind = "cli"

export interface AccountRecord {
  accountId: string
  provider: string
  connectionKind: AccountConnectionKind
  displayName: string
  credentialKind: AccountCredentialKind
  credentialValue: string
  description?: string
  isDefault: boolean
  createdAt: string
  updatedAt: string
}
