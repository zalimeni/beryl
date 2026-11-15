import { renderIcon } from '../lib/brand/render-icon';

// The browser tab icon. A neutral placeholder until a logo is supplied.
export const size = { width: 192, height: 192 };
export const contentType = 'image/png';

export default function Icon() {
  return renderIcon(size.width, false);
}
