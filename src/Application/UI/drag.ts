type DragEvent = {
    pointerId: number;
    isPrimary: boolean;
    clientX: number;
    clientY: number;
    target: unknown;
};

// one pointer dragging the view, as the props of the element it drags on. a
// second finger doesn't join in (its moves would throw the view back and
// forth between the two), and a drag the browser takes over ends like a lift
export const createDrag = (onDrag: (dx: number, dy: number) => void) => {
    let held: { id: number; x: number; y: number } | null = null;
    const end = (event: DragEvent) => {
        if (held?.id === event.pointerId) held = null;
    };
    return {
        onPointerDown(event: DragEvent) {
            // a new first finger always takes over, whatever was missed before
            if (held && !event.isPrimary) return;
            held = { id: event.pointerId, x: event.clientX, y: event.clientY };
            (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
        },
        onPointerMove(event: DragEvent) {
            if (held?.id !== event.pointerId) return;
            const dx = event.clientX - held.x;
            const dy = event.clientY - held.y;
            held.x = event.clientX;
            held.y = event.clientY;
            onDrag(dx, dy);
        },
        onPointerUp: end,
        onPointerCancel: end,
    };
};
