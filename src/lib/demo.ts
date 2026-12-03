/**
 * The shared demo account behind the "Try demo" button. Its password is not a
 * secret: anyone can sign in as it, and it may change everything (a reseed
 * restores the data). The seed creates it.
 */
export const DEMO_USER = {
  name: 'Demo visitor',
  email: 'demo@example.com',
  password: 'try-the-warehouse-demo',
} as const;
