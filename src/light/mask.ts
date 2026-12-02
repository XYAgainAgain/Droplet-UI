// A region's feather as alpha along its finite edges, painted with destination-in
export function maskRegion (ctx: CanvasRenderingContext2D, region: { top: number; right: number; bottom: number; left: number; feather: number }, width: number, height: number): void {
  const f = Math.max(0.5, region.feather);

  ctx.globalCompositeOperation = 'destination-in';

  const edge = (x0: number, y0: number, x1: number, y1: number): void => {
    const gradient = ctx.createLinearGradient(x0, y0, x1, y1);

    gradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 1)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  };

  if (Number.isFinite(region.top))    edge(0, region.top - f, 0, region.top + f);
  if (Number.isFinite(region.bottom)) edge(0, region.bottom + f, 0, region.bottom - f);
  if (Number.isFinite(region.left))   edge(region.left - f, 0, region.left + f, 0);
  if (Number.isFinite(region.right))  edge(region.right + f, 0, region.right - f, 0);

  ctx.globalCompositeOperation = 'source-over';
}
