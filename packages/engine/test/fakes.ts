// Obviously fake values. Secret-shaped strings are assembled at runtime so that
// no file in the repo contains something a secret scanner would flag.
const j = (...parts: string[]): string => parts.join('');

export const awsKey = j('AK', 'IA', 'FAKEFAKEFAKEFAKE');
export const githubToken = j('gh', 'p_', 'FAKE'.repeat(9));
export const githubPat = j('github', '_pat_', 'FAKE_'.repeat(8));
export const stripeKey = j('sk', '_live_', 'FAKE'.repeat(6));
export const stripeTestKey = j('sk', '_test_', 'FAKE'.repeat(6));
export const slackToken = j('xo', 'xb-', '000000000000-FAKEFAKEFAKE');
export const googleKey = j('AI', 'za', 'FAKE'.repeat(8), 'FAK');
export const openaiKey = j('s', 'k-', 'proj-', 'FAKE'.repeat(8));
export const anthropicKey = j('s', 'k-', 'ant-', 'FAKE'.repeat(8));
export const jwt = [
  j('ey', 'J', 'hbGciOiJub25lIn0'),
  j('ey', 'J', 'mYWtlIjp0cnVlfQ'),
  'FAKESIGNATURE',
].join('.');
export const privateKey = j(
  '-----BEGIN ', 'PRIVATE KEY-----\n', 'FAKEFAKEFAKE\nFAKEFAKEFAKE\n', '-----END ', 'PRIVATE KEY-----',
);
export const connectionString = j('postgres', '://', 'demo_user', ':', 'fake-pass', '@', 'db.example.test:5432/app');
export const randomToken = j('q7Zk2Lm9', 'Xc4Tn8Vb', '1Rw6Yp3Hd5');
// Published test numbers, not real accounts.
export const card = '4111111111111111';
export const aadhaar = '999941057058';
export const pan = 'ABCDE1234F';
export const ifsc = 'FAKE0123456';
export const email = 'demo.user@example.test';
export const phone = '9876500000';
