import { beforeEach, describe, expect, it } from 'vitest'
import { useStudioStore } from './studioStore'

describe('studio store', () => {
  beforeEach(() => {
    useStudioStore.setState({ layers: [], past: [], future: [], selectedLayerId: null, gesture: false, dirty: false })
  })

  it('adds layers and supports undo / redo', () => {
    const s = useStudioStore.getState()
    s.addTextLayer()
    const id = useStudioStore.getState().layers[0].id
    useStudioStore.getState().updateTextConfig(id, { text: 'Changed' })
    expect(useStudioStore.getState().layers[0].config).toMatchObject({ text: 'Changed' })
    useStudioStore.getState().undo()
    expect(useStudioStore.getState().layers[0].config).not.toMatchObject({ text: 'Changed' })
    useStudioStore.getState().undo()
    expect(useStudioStore.getState().layers).toHaveLength(0)
    useStudioStore.getState().redo()
    useStudioStore.getState().redo()
    expect(useStudioStore.getState().layers[0].config).toMatchObject({ text: 'Changed' })
  })

  it('records a whole drag gesture as one undo step', () => {
    useStudioStore.getState().addTextLayer()
    const id = useStudioStore.getState().layers[0].id
    const before = useStudioStore.getState().past.length
    useStudioStore.getState().beginGesture()
    for (let i = 0; i < 10; i++) useStudioStore.getState().updateTextConfig(id, { fontSize: 4 + i })
    useStudioStore.getState().endGesture()
    expect(useStudioStore.getState().past.length).toBe(before + 1)
    useStudioStore.getState().undo()
    expect(useStudioStore.getState().layers[0].config).toMatchObject({ fontSize: 4 })
  })

  it('reorders, duplicates and removes layers', () => {
    const s = useStudioStore.getState()
    s.addTextLayer()
    s.addTextLayer()
    const [a, b] = useStudioStore.getState().layers
    useStudioStore.getState().moveLayer(a.id, 1)
    expect(useStudioStore.getState().layers.map((l) => l.id)).toEqual([b.id, a.id])
    useStudioStore.getState().duplicateLayer(a.id)
    expect(useStudioStore.getState().layers).toHaveLength(3)
    useStudioStore.getState().removeLayer(a.id)
    expect(useStudioStore.getState().layers.find((l) => l.id === a.id)).toBeUndefined()
  })
})
