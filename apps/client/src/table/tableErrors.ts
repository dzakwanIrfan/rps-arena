// What a refused or failed table request means to a player (docs/ui-ux-overhaul/01-ux-audit-and-dev-cleanup.md §5).
// The raw message (HTTP status, gRPC text) stays in the Debug Drawer; the codes come from GRPC_CODES in
// ags/liarsTable.ts. null: no code at all, which is a 5xx, a timeout, or an ingress answer without a JSON body.
export function tableErrorText(code: string | null): string {
  switch (code) {
    case 'failed_precondition':
      return 'That phase just ended. Here is the table now.';
    case 'invalid_argument':
      return 'That move is banned at this table.';
    case 'permission_denied':
      return 'You are not seated at this table.';
    case 'not_found':
      return 'This table is gone. Head back to the Arena.';
    case 'unauthenticated':
      return 'Your sign-in expired. Sign in again.';
    case null:
    case 'unavailable':
    case 'aborted':
      // The poll keeps reading the table on its own; an action needs another click.
      return 'The table is not answering. Try again in a moment.';
    default:
      return 'Something went wrong at the table. Try again.';
  }
}
