import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

export const buttonVariants = cva('inline-flex shrink-0 items-center justify-center gap-2 rounded-md text-sm font-semibold transition-[background-color,color,border-color,box-shadow,transform] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-y-px disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0', {
  variants: {
    variant: {
      default: 'bg-primary text-primary-foreground shadow-sm hover:bg-primary-hover',
      secondary: 'bg-secondary text-secondary-foreground hover:bg-border-strong',
      outline: 'border border-border-strong bg-surface text-foreground hover:bg-surface-muted',
      ghost: 'text-foreground hover:bg-surface-muted',
      destructive: 'bg-danger text-white shadow-sm hover:brightness-90',
      link: 'h-auto rounded-none p-0 text-primary underline-offset-4 hover:underline',
    },
    size: {
      sm: 'h-8 px-3 text-xs',
      default: 'h-10 px-4',
      lg: 'h-11 px-5',
      icon: 'size-10 p-0',
      'icon-sm': 'size-8 p-0',
    },
  },
  defaultVariants: { variant: 'default', size: 'default' },
});

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> { asChild?: boolean }

export function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Component = asChild ? Slot : 'button';
  return <Component className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
