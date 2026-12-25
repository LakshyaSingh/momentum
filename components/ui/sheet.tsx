"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import { animate } from "framer-motion";
import { cn } from "@/lib/utils";
import { MomentumGlass } from "@/components/glass/liquid-glass";

export const Sheet = DialogPrimitive.Root;
export const SheetPortal = DialogPrimitive.Portal;

const SheetOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      // A modal dims what is behind it; it does not frost it. A blurred veil
      // turned the page milky white in light mode and cost a full-viewport
      // backdrop-filter on every frame the sheet moved.
      "fixed inset-0 z-50 bg-black/25 dark:bg-black/55 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className,
    )}
    {...props}
  />
));
SheetOverlay.displayName = DialogPrimitive.Overlay.displayName;

// Durations and the spring curve come from `.sheet-motion` in globals.css.
const sheetVariants = cva(
  "sheet-motion fixed z-50 overflow-hidden data-[state=open]:animate-in data-[state=closed]:animate-out",
  {
    variants: {
      side: {
        top: "inset-x-2 top-2 border-b data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top",
        bottom:
          "inset-x-2 bottom-2 data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom rounded-3xl",
        left: "inset-y-2 left-2 h-[calc(100%-1rem)] w-3/4 max-w-md data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left",
        right:
          "inset-y-2 right-2 h-[calc(100%-1rem)] w-full max-w-md data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right sm:max-w-lg",
      },
    },
    defaultVariants: { side: "right" },
  },
);

interface SheetContentProps
  extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>,
    VariantProps<typeof sheetVariants> {
  /**
   * Pinned above the scrolling body, so the title, the close button and any
   * header actions never scroll away or have content slide beneath them.
   */
  header?: React.ReactNode;
  /** Hide the close button when the header carries its own Cancel. */
  showClose?: boolean;
}

/** Apple's scroll projection: where a release at `velocity` px/s comes to rest. */
function project(velocity: number, decelerationRate = 0.998) {
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/** Progressive resistance past a boundary instead of a hard stop. */
function rubberband(overshoot: number, dimension: number, constant = 0.55) {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

type DragState = {
  pointerId: number;
  startY: number;
  base: number;
  dragging: boolean;
  history: { y: number; t: number }[];
};

export const SheetContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  SheetContentProps
>(({ side = "right", className, children, header, showClose = true, ...props }, ref) => {
  // A state-backed callback ref, not useRef: the glass package does not render
  // its children in the first commit, so a ref read during mount's layout
  // effect is still null. Storing the node in state re-runs the effect at the
  // moment it actually attaches.
  const [scroller, setScroller] = React.useState<HTMLDivElement | null>(null);
  const [lensOff, setLensOff] = React.useState(false);

  /*
   * A sheet keeps its lens when its content fits, and drops it once the content
   * has to scroll — the only case where the displacement graph is re-evaluated
   * per frame and costs dropped frames. See `.glass-lens-off` in globals.css
   * for the measurements.
   *
   * Latching via an observer, not a one-shot read. Two things defeat a single
   * measurement at mount: the scroller does not exist yet (the glass package
   * renders children after its own first commit), and even once it does, the
   * lens is a flex column whose height resolves later still. The observer
   * catches the overflow whenever layout actually settles.
   *
   * It only ever latches ON. Content grows as the user types into the notes
   * field, and a rim that popped in and out mid-edit would be more distracting
   * than either state on its own. Toggling a class (rather than swapping the
   * glass component) means this never remounts the form.
   */
  React.useLayoutEffect(() => {
    if (!scroller) return;

    const check = () => {
      if (scroller.scrollHeight > scroller.clientHeight + 1) setLensOff(true);
    };

    check();
    const observer = new ResizeObserver(check);
    observer.observe(scroller);
    if (scroller.firstElementChild) observer.observe(scroller.firstElementChild);
    return () => observer.disconnect();
  }, [scroller]);

  /*
   * Drag to dismiss, bottom sheets only. The drag starts from the pinned
   * header (grabber, title, actions), never from the form, so it cannot fight
   * the scroller or an input gaining focus. The transform goes on the dialog
   * content, never on the glass lens (tasks/lessons.md), and nothing here reads
   * visualViewport.
   *
   * The sheet follows the finger 1:1 from where it was grabbed, resists past
   * its resting point, and on release projects the finger's velocity forward
   * to decide between closing and settling back. Either way the spring starts
   * at the finger's velocity, so there is no seam between drag and animation,
   * and grabbing it again mid-flight picks it up from where it is.
   */
  const contentEl = React.useRef<HTMLDivElement | null>(null);
  const closeRef = React.useRef<HTMLButtonElement | null>(null);
  const drag = React.useRef<DragState | null>(null);
  const offset = React.useRef(0);
  const settle = React.useRef<ReturnType<typeof animate> | null>(null);
  const suppressClick = React.useRef(false);
  const draggable = side === "bottom";

  const setContentRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      // This component outlives the dialog content, which remounts on every
      // open, so a fresh node starts from rest rather than where the last
      // sheet was dragged away to.
      if (node && node !== contentEl.current) {
        settle.current?.stop();
        settle.current = null;
        drag.current = null;
        offset.current = 0;
      }
      contentEl.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );

  function paint(y: number) {
    offset.current = y;
    const el = contentEl.current;
    if (el) el.style.transform = y === 0 ? "" : `translate3d(0, ${y}px, 0)`;
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!draggable || e.button !== 0) return;
    settle.current?.stop();
    drag.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      base: offset.current,
      dragging: false,
      history: [{ y: e.clientY, t: e.timeStamp }],
    };
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dy = e.clientY - d.startY;
    if (!d.dragging) {
      // A little hysteresis, so a tap on Cancel or Save stays a tap.
      if (Math.abs(dy) < 10) return;
      d.dragging = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    d.history.push({ y: e.clientY, t: e.timeStamp });
    if (d.history.length > 6) d.history.shift();
    const raw = d.base + dy;
    const height = contentEl.current?.offsetHeight ?? 600;
    paint(raw < 0 ? -rubberband(-raw, height) : raw);
  }

  function onPointerEnd(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    drag.current = null;
    if (!d || !d.dragging || d.pointerId !== e.pointerId) return;
    // Swallow only the click the browser sends right after this pointerup,
    // so ending a drag on Cancel or Save does not also press it.
    suppressClick.current = true;
    window.setTimeout(() => {
      suppressClick.current = false;
    }, 0);

    const first = d.history[0]!;
    const last = d.history[d.history.length - 1]!;
    const dt = last.t - first.t;
    const velocity = dt > 0 ? ((last.y - first.y) / dt) * 1000 : 0;
    const height = contentEl.current?.offsetHeight ?? 600;
    const closes = offset.current + project(velocity) > height * 0.35 && velocity > -200;

    settle.current = animate(offset.current, closes ? height + 16 : 0, {
      type: "spring",
      // Bounce only when the release carried momentum back to rest.
      bounce: !closes && Math.abs(velocity) > 300 ? 0.15 : 0,
      duration: 0.4,
      velocity,
      onUpdate: paint,
      onComplete: () => {
        if (!closes) return;
        suppressClick.current = false;
        contentEl.current?.setAttribute("data-drag-dismissed", "");
        closeRef.current?.click();
      },
    });
  }

  return (
  <SheetPortal>
    <SheetOverlay />
    <DialogPrimitive.Content
      ref={setContentRef}
      className={cn(sheetVariants({ side }), className)}
      {...props}
    >
      <MomentumGlass
        variant="sheet"
        className={cn(
          "native-liquid-glass glass-panel glass-sheet grain relative flex h-full max-h-[inherit] min-h-0 w-full flex-col overflow-hidden",
          lensOff && "glass-lens-off",
        )}
      >
        <div
          className={cn(
            "relative flex-none px-6 pb-4 sm:px-8",
            draggable ? "touch-none select-none pt-2" : "pt-6 sm:pt-8",
          )}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onClickCapture={(e) => {
            if (!suppressClick.current) return;
            suppressClick.current = false;
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          {draggable && (
            <div aria-hidden className="mx-auto mb-3 h-1.5 w-9 rounded-full bg-foreground/20" />
          )}
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">{header}</div>
            <DialogPrimitive.Close
              ref={closeRef}
              className={cn(
                "-mr-2.5 -mt-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
                !showClose && "sr-only",
              )}
            >
              <X className="size-4" />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          </div>
        </div>
        <div
          ref={setScroller}
          className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] [-webkit-overflow-scrolling:touch] sm:px-8 sm:pb-8"
        >
          {children}
        </div>
      </MomentumGlass>
    </DialogPrimitive.Content>
  </SheetPortal>
  );
});
SheetContent.displayName = DialogPrimitive.Content.displayName;

export function SheetHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-col space-y-1.5 text-left", className)} {...props} />;
}

export const SheetTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-xl font-semibold tracking-tight", className)}
    {...props}
  />
));
SheetTitle.displayName = DialogPrimitive.Title.displayName;

export const SheetDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
SheetDescription.displayName = DialogPrimitive.Description.displayName;
