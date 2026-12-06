import * as React from 'react'
import { cn } from '@/lib/utils'

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type = 'text', ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      spellCheck={false}
      className={cn(
        'h-8 w-full rounded-md border border-border bg-background/60 px-2.5 text-[13px] text-foreground placeholder:text-subtle',
        'focus:border-accent focus:outline-none disabled:opacity-50',
        className,
      )}
      {...props}
    />
  ),
)
Input.displayName = 'Input'

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      spellCheck={false}
      className={cn(
        'w-full resize-none rounded-md border border-border bg-background/60 px-2.5 py-1.5 text-[13px] text-foreground placeholder:text-subtle',
        'focus:border-accent focus:outline-none',
        className,
      )}
      {...props}
    />
  ),
)
Textarea.displayName = 'Textarea'
