"use client";

import { Fragment } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { findNavItem } from "@/components/app/nav-sections";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";

// Section > Page > Details (for detail pages such as one batch or order).
function getTrail(pathname) {
  if (pathname === "/dashboard") return [{ title: "Dashboard" }];
  const match = findNavItem(pathname);
  if (!match) return [{ title: "Dashboard", href: "/dashboard" }];

  const { section, item } = match;
  const trail = [{ title: section.title }];
  if (item.href === pathname) {
    trail.push({ title: item.label });
  } else {
    trail.push({ title: item.label, href: item.href }, { title: "Details" });
  }
  return trail;
}

export function DashboardBreadcrumb() {
  const trail = getTrail(usePathname());

  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="flex-nowrap">
        {trail.map((crumb, index) => {
          const isLast = index === trail.length - 1;
          // On small screens show only the current page.
          const hideOnMobile = !isLast ? "hidden sm:inline-flex" : undefined;
          return (
            <Fragment key={`${crumb.title}-${index}`}>
              {index > 0 && <BreadcrumbSeparator className={hideOnMobile} />}
              <BreadcrumbItem className={hideOnMobile}>
                {isLast ? (
                  <BreadcrumbPage className="truncate">{crumb.title}</BreadcrumbPage>
                ) : crumb.href ? (
                  <BreadcrumbLink render={<Link href={crumb.href} />}>{crumb.title}</BreadcrumbLink>
                ) : (
                  <span>{crumb.title}</span>
                )}
              </BreadcrumbItem>
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
