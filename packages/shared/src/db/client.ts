import postgres from 'postgres';

let sqlClient: postgres.Sql | null = null;

/**
 * Gets or initializes the PostgreSQL database client
 */
export function getDbClient(connectionString?: string): postgres.Sql {
  if (!sqlClient) {
    const url = connectionString || process.env.DATABASE_URL;
    if (!url) {
      throw new Error('DATABASE_URL is required to initialize the PostgreSQL client.');
    }
    sqlClient = postgres(url, {
      max: 10,
      idle_timeout: 30,
      connect_timeout: 10,
    });
  }
  return sqlClient;
}

/**
 * Prevents the API from running with a PostgreSQL role that can bypass RLS.
 */
export async function assertDatabaseRoleIsRlsSafe(sql: postgres.Sql = getDbClient()): Promise<void> {
  const roles = await sql`
    SELECT rolname, rolsuper, rolbypassrls
    FROM pg_roles
    WHERE rolname = current_user
  `;
  const role = roles[0];

  if (!role || role.rolsuper || role.rolbypassrls) {
    throw new Error(
      `Unsafe PostgreSQL application role "${role?.rolname || 'unknown'}". ` +
      'The API must connect with a non-superuser role that does not have BYPASSRLS.'
    );
  }
}

export async function closeDbClient(): Promise<void> {
  if (sqlClient) {
    await sqlClient.end();
    sqlClient = null;
  }
}

/**
 * Executes a PostgreSQL query within an isolated tenant session context (setting app.current_tenant_id).
 * Guarantees Row-Level Security (RLS) enforcement.
 */
export async function withTenantContext<T>(
  tenantId: string,
  callback: (sql: postgres.Sql) => Promise<T>,
  connectionString?: string
): Promise<T> {
  const sql = getDbClient(connectionString);
  const result = await sql.begin(async (tx) => {
    // Set RLS tenant context variable for this transaction
    await tx`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`;
    return await callback(tx as unknown as postgres.Sql);
  });
  return result as unknown as T;
}
