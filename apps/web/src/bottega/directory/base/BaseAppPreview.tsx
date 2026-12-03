/**
 * [INPUT]: Base's table and row editor layouts and localized example records.
 * [OUTPUT]: A table preview, an editing preview, and the Base listing colors.
 * [POS]: Used by the Base directory cover and first-use listing.
 * [PROTOCOL]: Update this header when making changes.
 */

import { msg, T, useLocale, useMessages } from "gt-react";
import { CalendarDaysIcon, ChevronDownIcon, ListFilterIcon, Table2Icon } from "lucide-react";
import { Button } from "~/components/ui/button";
import { AppListingPreviews, AppPreviewFrame } from "../AppListing";

export const baseListingAppearance = {
  icon: "border-[#254ba3] bg-[#345fbc]",
  action: "[--primary:#2d55b2] [--primary-foreground:#fff]",
};

const tasks = [
  { title: msg("Organize the requirements"), status: msg("In progress"), day: 26 },
  { title: msg("Check the handoff list"), status: msg("To do"), day: 27 },
  { title: msg("Update the project plan"), status: msg("Done"), day: 28 },
] as const;

function useExampleDate() {
  const locale = useLocale();
  const format = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  return (day: number) => format.format(Date.UTC(2026, 10, day));
}

export function BaseTablePreview({ cover }: { cover?: boolean }) {
  const translate = useMessages();
  const date = useExampleDate();
  return (
    <div className="text-foreground">
      <div className="flex items-center justify-between gap-2 px-3 pt-2 text-sm font-semibold">
        <span className="flex min-w-0 items-center gap-1.5">
          <T>Task list</T>
          <ChevronDownIcon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
        </span>
        {cover ? (
          <span className="text-xs font-normal text-muted-foreground">
            <T>Example data</T>
          </span>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
        <span className="inline-flex items-center gap-1.5 rounded-md bg-muted px-2 py-1 text-xs font-medium">
          <Table2Icon aria-hidden className="size-3.5" />
          <T>Table</T>
        </span>
        {!cover ? (
          <Button variant="outline" size="compact">
            <ListFilterIcon aria-hidden />
            <T>Filter rows</T>
          </Button>
        ) : null}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-60 table-auto border-collapse text-left text-xs whitespace-nowrap [&_td]:border-t [&_td]:border-border [&_td]:px-2.5 [&_td]:py-1.5 [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:font-medium">
          <thead className="bg-muted/60 text-muted-foreground">
            <tr>
              <th scope="col" className="w-7 text-center">
                #
              </th>
              <th scope="col">
                <T>Task</T>
              </th>
              <th scope="col">
                <T>Status</T>
              </th>
              <th scope="col">
                <T>Date</T>
              </th>
            </tr>
          </thead>
          <tbody>
            {tasks.map((task, index) => (
              <tr key={task.title}>
                <td className="text-center text-muted-foreground">{index + 1}</td>
                <td>{translate(task.title)}</td>
                <td>
                  <span className="rounded-sm bg-primary/10 px-1.5 py-0.5">
                    {translate(task.status)}
                  </span>
                </td>
                <td className="text-muted-foreground">{date(task.day)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function BaseRecordPreview() {
  const translate = useMessages();
  const date = useExampleDate();
  const [record] = tasks;
  return (
    <div className="grid place-items-center bg-muted/60 p-3">
      <div className="w-full max-w-xs rounded-lg border border-border bg-background px-3 py-2.5 shadow-sm">
        <p className="text-sm font-semibold">
          <T>Edit row</T>
        </p>
        <dl className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,6.5rem),1fr))] gap-2 text-xs [&_dd]:mt-1 [&_dd]:flex [&_dd]:min-h-7 [&_dd]:items-center [&_dd]:justify-between [&_dd]:gap-1 [&_dd]:rounded-md [&_dd]:border [&_dd]:border-border [&_dd]:px-2 [&_dd]:py-1 [&_dt]:font-medium [&_dt]:text-muted-foreground">
          <div className="col-span-full">
            <dt>
              <T>Task</T>
            </dt>
            <dd>{translate(record.title)}</dd>
          </div>
          <div className="min-w-0">
            <dt>
              <T>Status</T>
            </dt>
            <dd>
              {translate(record.status)}
              <ChevronDownIcon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
            </dd>
          </div>
          <div className="min-w-0">
            <dt>
              <T>Date</T>
            </dt>
            <dd>
              {date(record.day)}
              <CalendarDaysIcon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
            </dd>
          </div>
        </dl>
        <div className="mt-2.5 flex justify-end gap-1.5">
          <Button variant="outline" size="compact">
            <T>Cancel</T>
          </Button>
          <Button size="compact">
            <T>Save</T>
          </Button>
        </div>
      </div>
    </div>
  );
}

export function BaseAppPreview() {
  return (
    <AppListingPreviews>
      <AppPreviewFrame
        icon={<Table2Icon />}
        title={<T>Base</T>}
        caption={<T>Table view</T>}
        description={<T>Browse project records and filter them by field.</T>}
        tone="bg-[#e8effd] text-[#263754] dark:bg-[#233653] dark:text-[#eef3ff]"
      >
        <BaseTablePreview />
      </AppPreviewFrame>
      <AppPreviewFrame
        icon={<Table2Icon />}
        title={<T>Base</T>}
        caption={<T>Edit record</T>}
        description={<T>Open a row to update its task, status, and date.</T>}
        tone="bg-[#283c64] text-[#eef3ff]"
      >
        <BaseRecordPreview />
      </AppPreviewFrame>
    </AppListingPreviews>
  );
}
