// Small shared channel between the Studio components and global shortcuts
// (kept separate to avoid import cycles).

export const OPEN_EXPORT_EVENT = 'markflowx:open-export'

/** Layer centres (in % of frame) as last rendered by the preview stage. */
const centers = new Map<string, { x: number; y: number }>()

export function reportLayerCenters(list: { id: string; x: number; y: number }[]) {
  centers.clear()
  for (const c of list) centers.set(c.id, { x: c.x, y: c.y })
}

export function layerCenterPercent(id: string) {
  return centers.get(id) ?? { x: 50, y: 50 }
}
