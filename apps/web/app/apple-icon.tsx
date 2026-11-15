import { renderIcon } from '../lib/brand/render-icon';

// The Home Screen icon on an iPhone. iOS rounds the corners itself, so the
// image fills the whole square. A neutral placeholder until a logo is supplied.
export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

export default function AppleIcon() {
  return renderIcon(size.width, false);
}
