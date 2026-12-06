import * as ProgressPrimitive from '@radix-ui/react-progress'

import { cn } from '@/lib/utils'

export function Progress({
  value,
  className,
  indicatorClassName,
}: {
  value: number
  className?: string
  indicatorClassName?: string
}) {
  const v = Math.max(0, Math.min(100, value))
  return (
    <ProgressPrimitive.Root value={v} className={cn('relative h-1.5 w-full overflow-hidden rounded-full bg-border', className)}>
      <ProgressPrimitive.Indicator
        className={cn('h-full bg-primary transition-[width] duration-300', indicatorClassName)}
        style={{ width: `${v}%` }}
      />
    </ProgressPrimitive.Root>
  )
}

