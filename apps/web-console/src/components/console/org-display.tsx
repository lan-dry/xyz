"use client";

import { Building2, Check, ChevronDown } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { consoleApi } from "@/lib/api";
import { idApi } from "@/lib/id-api";
import type { ConsoleOrganization, MeResponse } from "@/lib/types";
import { isBankDemoProfile } from "@/lib/ui-profile";

import styles from "./org-display.module.css";

export function OrgDisplay({
  organization,
  organizations,
}: {
  organization: ConsoleOrganization;
  organizations: ConsoleOrganization[];
}) {
  const [open, setOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const router = useRouter();

  const hidePlan = isBankDemoProfile();

  const planQuery = useQuery({
    queryKey: ["console", "plan-usage"],
    enabled: !hidePlan,
    queryFn: () =>
      consoleApi<{ plan_usage: { plan: string; display_name: string } }>(
        "/organization/plan-usage",
      ),
  });
  const meQuery = useQuery({
    queryKey: ["id", "me"],
    queryFn: () => idApi<MeResponse>("/auth/me"),
    staleTime: 60_000,
  });
  const allowSelfServeCreate =
    meQuery.data?.capabilities?.allow_self_serve_org_create === true;
  const planLabel = hidePlan ? undefined : planQuery.data?.plan_usage.display_name;

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  async function switchOrg(orgId: string) {
    if (orgId === organization.organization_id || switching) return;
    setSwitching(true);
    setOpen(false);
    try {
      await idApi<MeResponse>("/orgs/switch", {
        method: "POST",
        body: JSON.stringify({ organization_id: orgId }),
      });
      await queryClient.invalidateQueries();
      router.refresh();
    } catch (err) {
      console.error(err);
    } finally {
      setSwitching(false);
    }
  }

  return (
    <div className={styles.wrap}>
      <Building2 size={16} className={styles.icon} aria-hidden />
      <span className={styles.label}>Organization</span>
      <div className={styles.relative} ref={rootRef}>
        <button
          type="button"
          className={`${styles.orgBtn} ${styles.orgBtnInteractive}`}
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-haspopup="listbox"
          disabled={switching}
          title="Switch organization or create a new one"
        >
          <span className={styles.orgName}>
            {switching ? "Switching…" : organization.name}
          </span>
          <ChevronDown size={14} aria-hidden />
        </button>
        {open ? (
          <div className={styles.menu} role="listbox" aria-label="Organizations">
            {organizations.map((org) => (
              <button
                key={org.organization_id}
                type="button"
                role="option"
                aria-selected={org.organization_id === organization.organization_id}
                className={`${styles.menuItem} ${
                  org.organization_id === organization.organization_id
                    ? styles.menuItemActive
                    : ""
                }`}
                onClick={() => switchOrg(org.organization_id)}
              >
                <span>
                  {org.name}
                  <span className={styles.orgSlug}> · {org.slug}</span>
                </span>
                {org.organization_id === organization.organization_id ? (
                  <Check size={14} aria-hidden />
                ) : null}
              </button>
            ))}
            {allowSelfServeCreate ? (
              <>
                <div className={styles.menuDivider} role="separator" />
                <Link
                  href="/create-organization"
                  className={styles.menuLink}
                  onClick={() => setOpen(false)}
                >
                  Create organization
                </Link>
              </>
            ) : null}
          </div>
        ) : null}
      </div>
      {planLabel ? (
        <Link
          href="/aegis/settings/billing"
          className={styles.planBadge}
          title="Plan & billing"
        >
          {planLabel}
        </Link>
      ) : null}
      <span className={styles.orgSlug}>{organization.slug}</span>
      <span className={styles.hint}>· APS-1 ledger</span>
    </div>
  );
}
