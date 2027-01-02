import { Slot } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cva } from 'class-variance-authority'
import { twMerge } from 'tailwind-merge'
const variants = cva(
  'btn inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors disabled:opacity-50',
  {
    variants: { variant: { default: 'primary', outline: 'outlineBtn', ghost: 'ghost', danger: 'danger' } },
    defaultVariants: { variant: 'default' },
  },
)
export function Button({
  variant,
  className,
  asChild,
  ...props
}: ComponentProps<'button'> & { variant?: 'default' | 'outline' | 'ghost' | 'danger'; asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : 'button'
  return <Comp className={twMerge(variants({ variant }), className)} {...props} />
}
