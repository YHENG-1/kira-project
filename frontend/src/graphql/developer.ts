// Service accounts: keys that let a program call Kira's API, limited to the scopes they are given.
import { gql } from "../api";

export type Scope = { key: string; name: string; description: string };
export type ServiceAccount = {
  id: number;
  name: string;
  description: string;
  scopes: string[];
  /** The start of the key, to tell keys apart; the key itself is only ever shown at creation. */
  key_hint: string;
  created_by: string;
  created_at: string;
  last_used_at: string | null;
};

const ACCOUNT = `id name description scopes key_hint created_by created_at last_used_at`;

export const listServiceAccounts = (): Promise<ServiceAccount[]> =>
  gql(`query ServiceAccounts { service_accounts { ${ACCOUNT} } }`).then((d) => d.service_accounts);

export const listScopes = (): Promise<Scope[]> =>
  gql(`query ServiceAccountScopes { service_account_scopes { key name description } }`).then((d) => d.service_account_scopes);

/** Resolves to the new account and its key. The key cannot be fetched again. */
export const createServiceAccount = (input: { name: string; description: string; scopes: string[] }): Promise<{ key: string; account: ServiceAccount }> =>
  gql(`mutation CreateServiceAccount($input: ServiceAccountInput!) { create_service_account(input: $input) { key account { ${ACCOUNT} } } }`, { input }).then(
    (d) => d.create_service_account
  );

export const revokeServiceAccount = (id: number): Promise<number> =>
  gql(`mutation RevokeServiceAccount($id: Int!) { revoke_service_account(id: $id) }`, { id }).then((d) => d.revoke_service_account);
