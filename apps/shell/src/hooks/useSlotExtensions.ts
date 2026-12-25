import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { extensionRegistry, type RegisteredExtension } from '@/lib/extensions'
import { useExtensions } from '@/components/ExtensionProvider'

const noopSubscribe = () => () => {}

/** The contributions to a slot that apply to the current view, kept current. */
export function useSlotExtensions(slotId: string, context: any): RegisteredExtension[] {
  const registeredCount = useExtensions()?.extensions?.length ?? 0
  const [version, setVersion] = useState(0)
  const isHydrated = useSyncExternalStore(noopSubscribe, () => true, () => false)

  useEffect(() => extensionRegistry.onSlotChange(slotId, () => setVersion(v => v + 1)), [slotId])

  return useMemo(() => {
    if (!isHydrated) return []
    return extensionRegistry.getExtensionsForSlot(slotId, context)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the registry is read again when either count moves
  }, [slotId, context, isHydrated, registeredCount, version])
}
