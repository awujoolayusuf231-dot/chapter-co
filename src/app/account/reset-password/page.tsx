import type { Metadata } from 'next';
import { PasswordRecovery } from '@/components/password-recovery';

export const metadata: Metadata = { title: 'Reset your password' };

export default function ResetPasswordPage() {
  return <PasswordRecovery />;
}
