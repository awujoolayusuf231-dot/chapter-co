import { getPublishedBook, createSocialImage } from '@/lib/social-metadata';

export const revalidate = 3600;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const book = await getPublishedBook(id);
  return createSocialImage(book);
}
