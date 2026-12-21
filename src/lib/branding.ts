import { apiRequest } from './api/client';
import { useEffect, useState } from 'react';
type Brand = {
  company: string;
  logo?: string;
  contact?: string;
  greeting?: string;
  address?: string;
  currency?: string;
  zone?: string;
};
export const brand = () =>
  apiRequest<Brand>('/brand', { auth: false }).catch((): Brand => ({ company: 'NestCRM' }));
export function useBrand() {
  const [data, set] = useState<Brand>({ company: 'NestCRM' });
  useEffect(() => {
    let active = true;
    brand().then((v) => {
      if (active) set(v);
    });
    return () => {
      active = false;
    };
  }, []);
  return data;
}
export async function drawBrand(
  c: CanvasRenderingContext2D,
  value: Brand,
  y: number,
  width: number,
) {
  let x = 80;
  if (value.logo) {
    try {
      const image = new Image();
      image.src = value.logo;
      await image.decode();
      c.fillStyle = 'white';
      c.fillRect(x, y - 51, 66, 66);
      c.drawImage(image, x, y - 51, 66, 66);
      x += 82;
    } catch {
      /* Retain the company name if this browser cannot decode the image. */
    }
  }
  c.textAlign = 'left';
  c.fillStyle = 'white';
  c.font = '600 48px ' + getComputedStyle(document.body).fontFamily;
  c.fillText(value.company, x, y, width - (x - 80));
}
