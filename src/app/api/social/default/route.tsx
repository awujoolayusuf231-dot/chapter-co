import { createSocialImage } from '@/lib/social-metadata';

export const revalidate = 86400;

export async function GET() {
  return createSocialImage();
}
