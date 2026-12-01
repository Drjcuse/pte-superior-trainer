/** iPhone, iPod and iPad. iPadOS reports itself as a Mac, so a touch screen gives it away. */
export function isIOS(device: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> = navigator): boolean {
  return /iPhone|iPad|iPod/.test(device.userAgent) || (/Macintosh/.test(device.userAgent) && device.maxTouchPoints > 1);
}
