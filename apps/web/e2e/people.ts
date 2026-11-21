// The test people that supabase/seed.sql creates. Their passwords are public
// TEST-ONLY values: they exist only on local stacks and preview branches,
// and guard nothing. Set E2E_*_PASSWORD to use others.

export type Person = 'admin' | 'editor' | 'groceries';

export const PEOPLE: Readonly<Record<Person, { email: string; password: string }>> = {
  admin: {
    email: 'e2e-admin@example.test',
    password: process.env.E2E_ADMIN_PASSWORD ?? 'beryl-e2e-admin-test',
  },
  editor: {
    email: 'e2e-editor@example.test',
    password: process.env.E2E_EDITOR_PASSWORD ?? 'beryl-e2e-editor-test',
  },
  groceries: {
    email: 'e2e-groceries@example.test',
    password: process.env.E2E_GROCERIES_PASSWORD ?? 'beryl-e2e-groceries-test',
  },
};
