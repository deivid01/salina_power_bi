import { db } from './db';
import { ApiError } from './http';
export async function validateSection(id: number) {
  if (id !== 0 && !(await db.section.findUnique({ where: { id }, select: { id: true } })))
    throw new ApiError(
      400,
      'SECTION_NOT_FOUND',
      'Seção não encontrada. Atualize o cadastro pela integração.',
    );
}
