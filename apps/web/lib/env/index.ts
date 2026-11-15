// Import server code from './server' directly. It is not re-exported here,
// so a client component that imports this file cannot pull it in.
export {
  getClientEnv,
  isGoogleSignInEnabled,
  parseClientEnv,
  parseGoogleEnabled,
  type ClientEnv,
} from './client';
export { EnvError } from './parse';
