import { useLayoutEffect, useState, type RefObject } from 'react';

export const PHONE_WIDTH = 390;
export const PHONE_HEIGHT = 760;

/**
 * Fit the phone frame into its preview column and the viewport, never above 1×.
 * The caller sizes a wrapper by the returned scale and transforms the frame, so
 * the scrolling body and footer stay inside the frame instead of being cut off.
 */
export function useFitScale(ref: RefObject<HTMLElement | null>): number {
  const [scale, setScale] = useState(1);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;

    const measure = () => {
      // The wrap is centred and only as wide as the phone, so the column width is
      // the real limit for the frame.
      const columnWidth = element.parentElement?.clientWidth ?? element.clientWidth;
      const byWidth = (columnWidth - 16) / PHONE_WIDTH;
      // Measure from where the phone actually starts: page toolbar, the "Preview as"
      // row, the mode toggle, then the line under the phone.
      const top = element.getBoundingClientRect().top + 50;
      const byHeight = (window.innerHeight - top - 56) / PHONE_HEIGHT;
      setScale(Math.max(0.55, Math.min(1, byWidth, byHeight)));
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [ref]);

  return scale;
}
