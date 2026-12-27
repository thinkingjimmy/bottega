/**
 * [INPUT]: Visible thread count for the thread group being edited.
 * [OUTPUT]: Inline member count badge shown beside the Edit group dialog title.
 * [POS]: Rendered inside ThreadGroupDialog's header to replace the redundant preview row.
 * [PROTOCOL]: Update this header when making changes.
 */
import { part, plural, useGT } from "gt-react";

export function BottegaThreadGroupCount(props: { readonly count: number }) {
  const gt = useGT();
  if (props.count <= 0) return null;
  return (
    <span className="text-xs font-normal text-muted-foreground tabular-nums">
      {gt`${plural(
        { count: props.count },
        {
          one: part`${{ count: props.count }} thread`,
          other: part`${{ count: props.count }} threads`,
        },
      )}`}
    </span>
  );
}
