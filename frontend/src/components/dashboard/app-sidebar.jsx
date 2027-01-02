"use client";

import { ChevronRightIcon, MapPinIcon, SyringeIcon } from "lucide-react";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { findNavItem, sectionsFor } from "@/components/app/nav-sections";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarSeparator,
  useSidebar,
} from "@/components/ui/sidebar";

const COLLAPSED_KEY = "pharmatwin.nav.collapsed";
// Between the phone breakpoint (Sheet) and this width the sidebar starts as
// an icon rail; the user can still expand it.
const RAIL_QUERY = "(min-width: 768px) and (max-width: 1279px)";

// Remembered collapsed groups (ids), kept in localStorage.
function useCollapsedGroups() {
  const [collapsed, setCollapsed] = useState(() => new Set());

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? "[]");
      // Read after mount so the server and first client render match.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (Array.isArray(saved)) setCollapsed(new Set(saved));
    } catch {
      // Ignore unreadable storage; all groups stay open.
    }
  }, []);

  const toggle = (id, open) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (open) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
      } catch {
        // Storage full or blocked: the state still applies for this visit.
      }
      return next;
    });
  };

  return [collapsed, toggle];
}

// role: the signed-in user's role (null when inactive). It hides pages the
// role cannot use; the backend still checks every request.
export function AppSidebar({ role = null }) {
  const pathname = usePathname();
  const sections = sectionsFor(role);
  const activeHref = findNavItem(pathname)?.item.href ?? (pathname === "/dashboard" ? "/dashboard" : null);
  const { isMobile, setOpenMobile, setOpen, state } = useSidebar();
  const [collapsed, toggleGroup] = useCollapsedGroups();
  const isRail = state === "collapsed" && !isMobile;

  // Start as an icon rail on medium screens and open again on wide ones.
  useEffect(() => {
    const query = window.matchMedia(RAIL_QUERY);
    if (query.matches) setOpen(false);
    const onChange = () => {
      if (query.matches) setOpen(false);
      else if (window.innerWidth >= 1280) setOpen(true);
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [setOpen]);

  // Close the mobile drawer after choosing a page.
  const handleNavigate = () => {
    if (isMobile) setOpenMobile(false);
  };

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              render={<Link href="/dashboard" onClick={handleNavigate} />}
            >
              <span className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                <SyringeIcon className="size-4" aria-hidden="true" />
              </span>
              <span className="grid flex-1 text-left leading-tight">
                <span className="truncate font-semibold">PharmaTwin</span>
                <span className="truncate text-xs text-muted-foreground">
                  Supply chain digital twin
                </span>
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent className="gap-0">
        {sections.map((section) => {
          const open = isRail || !collapsed.has(section.id);
          const items = (
            <SidebarMenu>
              {section.items.map((item) =>
                item.notImplemented ? (
                  <SidebarMenuItem key={item.id}>
                    <SidebarMenuButton aria-disabled="true" tooltip={`${item.label} (not implemented)`} className="cursor-default opacity-60 hover:bg-transparent">
                      <item.icon aria-hidden="true" />
                      <span>{item.label}</span>
                      <span className="ml-auto text-[10px] tracking-wide text-muted-foreground uppercase">Not implemented</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ) : (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton
                    isActive={activeHref === item.href}
                    tooltip={item.label}
                    render={<Link href={item.href} onClick={handleNavigate} />}
                  >
                    <item.icon aria-hidden="true" />
                    <span>{item.label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                )
              )}
            </SidebarMenu>
          );

          // The Overview section holds only the dashboard: no heading.
          if (section.id === "overview") {
            return (
              <SidebarGroup key={section.id} className="py-1">
                <SidebarGroupContent>{items}</SidebarGroupContent>
              </SidebarGroup>
            );
          }

          return (
            <Collapsible
              key={section.id}
              open={open}
              onOpenChange={(next) => toggleGroup(section.id, next)}
              render={<SidebarGroup className="py-1" />}
            >
              <SidebarGroupLabel
                render={
                  <CollapsibleTrigger className="group/label w-full justify-between hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" />
                }
              >
                {section.title}
                <ChevronRightIcon
                  aria-hidden="true"
                  className="transition-transform duration-150 group-data-[panel-open]/label:rotate-90"
                />
              </SidebarGroupLabel>
              <CollapsibleContent>
                <SidebarGroupContent>{items}</SidebarGroupContent>
              </CollapsibleContent>
            </Collapsible>
          );
        })}
      </SidebarContent>

      <SidebarSeparator />
      <SidebarFooter>
        <div className="flex items-center gap-2 px-2 py-1 text-xs text-sidebar-foreground/70 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
          <MapPinIcon className="size-4 shrink-0" aria-hidden="true" />
          <span className="group-data-[collapsible=icon]:hidden">Region: Sri Lanka</span>
        </div>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
