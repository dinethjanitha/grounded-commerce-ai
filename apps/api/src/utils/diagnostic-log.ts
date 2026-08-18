type DiagnosticValue = string | number | boolean | null;
type DiagnosticFields = Record<string, DiagnosticValue | DiagnosticValue[]>;

export function diagnosticLog(event: string, fields: DiagnosticFields = {}) {
  try {
    console.info(JSON.stringify({ timestamp: new Date().toISOString(), component: 'assistant_pipeline', event, ...fields }));
  } catch {
    console.info(JSON.stringify({ timestamp: new Date().toISOString(), component: 'assistant_pipeline', event: 'diagnostic_log_failed', original_event: event }));
  }
}

export function diagnosticError(error: unknown): { error_name: string; error_code: string; status_code: number | null; issue_paths: string[] } {
  const value = error as { name?: unknown; code?: unknown; statusCode?: unknown; errors?: Array<{ path?: unknown[] }> };
  const issuePaths = Array.isArray(value?.errors)
    ? value.errors.map((issue) => Array.isArray(issue.path) ? issue.path.map((part) => String(part)).join('.') : '').filter(Boolean).slice(0, 10)
    : [];
  return {
    error_name: typeof value?.name === 'string' ? value.name.slice(0, 80) : 'Error',
    error_code: value?.name === 'ZodError' ? 'ZOD_VALIDATION_ERROR' : typeof value?.code === 'string' ? value.code.slice(0, 100) : typeof (error as Error)?.message === 'string' ? (error as Error).message.slice(0, 100) : 'UNKNOWN',
    status_code: typeof value?.statusCode === 'number' ? value.statusCode : null,
    issue_paths: issuePaths,
  };
}
