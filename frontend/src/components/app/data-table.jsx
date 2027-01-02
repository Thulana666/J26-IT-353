"use client";

import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon, ChevronLeftIcon, ChevronRightIcon, MoreHorizontalIcon, SearchIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { EmptyState } from "@/components/app/states";
import { DetailSheet } from "@/components/app/detail-sheet";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

// Shared table. Server pages pass already-rendered cells, so badges, links and
// forms inside cells keep working as before.
//
// columns: [{ key, header, sortable?, align?: "right", className? }]
// rows:    [{ id, cells: { [key]: node }, sort?: { [key]: string | number },
//            search?: string, actions?: [{ label, href }] | node,
//            detail?: { title, description?, body, footer? } }]
// toolbar: filters shown above the table (left); `searchable` adds a quick
//          filter over row.search on the right.
// pageSize: rows per page for client-side paging; 0 turns it off (use it when
//          the page is already paged by the server).
// empty:   { title, description?, action? } when there are no rows.
export function DataTable({
  columns,
  rows,
  toolbar,
  searchable = false,
  searchPlaceholder = "Filter rows",
  pageSize = 25,
  empty = { title: "Nothing to show" },
  defaultSort,
  caption,
  className,
}) {
  const [sort, setSort] = useState(defaultSort ?? null); // { key, dir }
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [openRow, setOpenRow] = useState(null);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((row) => (row.search ?? "").toLowerCase().includes(needle));
  }, [rows, query]);

  const sorted = useMemo(() => {
    if (!sort) return filtered;
    const factor = sort.dir === "desc" ? -1 : 1;
    return [...filtered].sort((a, b) => {
      const left = a.sort?.[sort.key];
      const right = b.sort?.[sort.key];
      if (left === right) return 0;
      if (left === undefined || left === null) return 1;
      if (right === undefined || right === null) return -1;
      if (typeof left === "number" && typeof right === "number") return (left - right) * factor;
      return String(left).localeCompare(String(right), undefined, { numeric: true }) * factor;
    });
  }, [filtered, sort]);

  const pageCount = pageSize > 0 ? Math.max(1, Math.ceil(sorted.length / pageSize)) : 1;
  const current = Math.min(page, pageCount - 1);
  const visible = pageSize > 0 ? sorted.slice(current * pageSize, (current + 1) * pageSize) : sorted;
  const hasActions = rows.some((row) => row.actions);
  const detailRow = openRow ? rows.find((row) => row.id === openRow) : null;

  function toggleSort(key) {
    setPage(0);
    setSort((previous) => {
      if (previous?.key !== key) return { key, dir: "asc" };
      if (previous.dir === "asc") return { key, dir: "desc" };
      return null;
    });
  }

  // A row with details opens them on click, unless the click was on a
  // control inside the row (link, button, field).
  function handleRowClick(event, row) {
    if (!row.detail) return;
    if (event.target.closest("a, button, input, select, textarea, label, form, [role='menuitem']")) return;
    setOpenRow(row.id);
  }

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {(toolbar || searchable) && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex min-w-0 flex-1 flex-wrap items-end gap-2">{toolbar}</div>
          {searchable && (
            <div className="relative sm:w-64">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(0);
                }}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="h-8 pl-8"
              />
            </div>
          )}
        </div>
      )}

      {sorted.length === 0 ? (
        <EmptyState title={query ? "No rows match the filter" : empty.title} action={query ? null : empty.action}>
          {query ? "Clear or change the filter to see more rows." : empty.description}
        </EmptyState>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            {caption && <caption className="sr-only">{caption}</caption>}
            <TableHeader>
              <TableRow>
                {columns.map((column) => {
                  const active = sort?.key === column.key;
                  const SortIcon = !active ? ArrowUpDownIcon : sort.dir === "asc" ? ArrowUpIcon : ArrowDownIcon;
                  return (
                    <TableHead
                      key={column.key}
                      className={cn(column.align === "right" && "text-right", column.className)}
                      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                    >
                      {column.sortable ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(column.key)}
                          className={cn(
                            "-mx-1 inline-flex items-center gap-1 rounded px-1 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
                            active && "text-foreground",
                            column.align === "right" && "flex-row-reverse"
                          )}
                        >
                          {column.header}
                          <SortIcon className={cn("size-3", !active && "opacity-50")} aria-hidden="true" />
                        </button>
                      ) : (
                        column.header
                      )}
                    </TableHead>
                  );
                })}
                {hasActions && (
                  <TableHead className="w-10">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((row) => (
                <TableRow
                  key={row.id}
                  onClick={(event) => handleRowClick(event, row)}
                  onKeyDown={(event) => {
                    if (row.detail && event.key === "Enter" && event.target === event.currentTarget) setOpenRow(row.id);
                  }}
                  tabIndex={row.detail ? 0 : undefined}
                  className={cn(
                    row.detail && "cursor-pointer focus-visible:bg-muted/60 focus-visible:outline-none",
                    row.className
                  )}
                >
                  {columns.map((column) => (
                    <TableCell
                      key={column.key}
                      className={cn("align-top", column.align === "right" && "text-right tabular-nums", column.className)}
                    >
                      {row.cells[column.key]}
                    </TableCell>
                  ))}
                  {hasActions && (
                    <TableCell className="text-right align-top">
                      {Array.isArray(row.actions) ? <RowActions items={row.actions} /> : row.actions}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {pageSize > 0 && sorted.length > pageSize && (
        <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
          <span className="tabular-nums">
            {current * pageSize + 1}-{Math.min((current + 1) * pageSize, sorted.length)} of {sorted.length}
          </span>
          <div className="flex items-center gap-1">
            <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={current === 0} onClick={() => setPage(current - 1)}>
              <ChevronLeftIcon aria-hidden="true" />
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="Next page"
              disabled={current >= pageCount - 1}
              onClick={() => setPage(current + 1)}
            >
              <ChevronRightIcon aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}

      {detailRow?.detail && (
        <DetailSheet
          open
          onOpenChange={(next) => !next && setOpenRow(null)}
          title={detailRow.detail.title}
          description={detailRow.detail.description}
          footer={detailRow.detail.footer}
        >
          {detailRow.detail.body}
        </DetailSheet>
      )}
    </div>
  );
}

// Row menu of links: items: [{ label, href }].
export function RowActions({ items, label = "Row actions" }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={label} />}>
        <MoreHorizontalIcon aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {items.map((item) => (
          <DropdownMenuItem key={item.href + item.label} render={<Link href={item.href} />}>
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
