/* eslint-disable react-refresh/only-export-components */
import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { Spinner } from "./spinner";
import "../../styles/button.css";

function cn(...classes) {
  return classes.filter(Boolean).join(" ");
}

const buttonVariants = ({ variant = "default", size = "default", className = "" } = {}) => {
  return cn("btn", `btn-${variant}`, `size-${size}`, className);
};

// variants: default, accent (main call to action), outline, secondary, ghost, destructive, link
// `loading` shows a spinner and disables the button
const Button = React.forwardRef(
  ({ className, variant, size, asChild = false, loading = false, disabled, children, ...props }, ref) => {
    if (asChild) {
      return (
        <Slot className={buttonVariants({ variant, size, className })} ref={ref} {...props}>
          {children}
        </Slot>
      );
    }
    return (
      <button
        className={buttonVariants({ variant, size, className })}
        ref={ref}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        {...props}
      >
        {loading && <Spinner size="sm" />}
        {children}
      </button>
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
