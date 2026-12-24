export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
// O Prisma informa o conflito como P2034 durante a transação e como erro do adaptador na confirmação.
export function isWriteConflict(error: unknown) {
  const { code, cause } = error as { code?: string; cause?: { kind?: string } };
  return code === 'P2034' || cause?.kind === 'TransactionWriteConflict';
}
