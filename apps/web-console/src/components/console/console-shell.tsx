"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  BookOpen,
  ExternalLink,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { isNavActive, navForProfile, type ConsoleNavItem } from "@/lib/console-nav";
import { canManageOrg } from "@/lib/org-roles";
import { isBankDemoProfile } from "@/lib/ui-profile";
import {
  applyConsoleTheme,
  persistConsoleTheme,
  resolveConsoleTheme,
  toggleConsoleTheme,
  type ConsoleTheme,
} from "@/lib/console-theme";
import {
  environmentLabel,
  persistConsoleEnvironment,
  readConsoleEnvironment,
  type ConsoleEnvironment,
} from "@/lib/console-environment";
import { VISIBLE_PLATFORM_PRODUCTS } from "@/lib/products";
import { docsUrl, MARKETING_URL, PLATFORM_URL } from "@/lib/site-urls";
import { consoleApi } from "@/lib/api";
import { useSandboxStatus } from "@/lib/tenant-copy";
import type { ConsoleImpersonation, ConsoleOrganization, ConsoleUser } from "@/lib/types";

import { SalanorLogo } from "@/components/salanor-logo";

import { OrgDisplay } from "./org-display";
import shell from "./console-shell.module.css";
import { ui } from "./console-ui";

const SIDEBAR_KEY = "salanor.console.sidebar.collapsed";

function TopLink({
  href,
  label,
  icon: Icon,
  external,
}: {
  href: string;
  label: string;
  icon: typeof ExternalLink;
  external?: boolean;
}) {
  const className = `${ui.btn} ${ui.btnGhost} ${shell.utilityLink}`;
  if (external) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
        <Icon size={14} aria-hidden />
        {label}
      </a>
    );
  }
  return (
    <a href={href} className={className}>
      <Icon size={14} aria-hidden />
      {label}
    </a>
  );
}

export function ConsoleShell({
  product,
  navItems = navForProfile(),
  user,
  platformStaff = false,
  impersonation = null,
  onEndImpersonation,
  organization,
  organizations,
  onLogout,
  children,
}: {
  product: "aegis" | "insurance";
  navItems?: ConsoleNavItem[];
  user: ConsoleUser;
  /** Salanor employee: link to Platform Ops app in header (not in customer sidebar). */
  platformStaff?: boolean;
  impersonation?: ConsoleImpersonation | null;
  onEndImpersonation?: () => void;
  organization: ConsoleOrganization;
  organizations: ConsoleOrganization[];
  onLogout: () => void;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [theme, setTheme] = useState<ConsoleTheme>("light");
  const [environment, setEnvironment] = useState<ConsoleEnvironment>("production");

  const pendingApprovalsQuery = useQuery({
    queryKey: ["console", "approvals", "pending", "nav-badge", environment],
    queryFn: () =>
      consoleApi<{ approvals: unknown[] }>(
        `/approvals?status=pending&environment=${environment}`,
      ),
    refetchInterval: 15_000,
    enabled: product === "aegis",
  });
  const pendingCount = pendingApprovalsQuery.data?.approvals?.length ?? 0;
  const sandboxStatus = useSandboxStatus();
  const sandbox = sandboxStatus.data?.is_sandbox === true ? sandboxStatus.data : null;

  useEffect(() => {
    setCollapsed(window.localStorage.getItem(SIDEBAR_KEY) === "1");
    const resolved = resolveConsoleTheme();
    applyConsoleTheme(resolved);
    setTheme(resolved);
    setEnvironment(readConsoleEnvironment());
    function onEnv(e: Event) {
      const detail = (e as CustomEvent).detail;
      if (detail === "sandbox" || detail === "production") setEnvironment(detail);
    }
    window.addEventListener("salanor:console-environment", onEnv);
    return () => window.removeEventListener("salanor:console-environment", onEnv);
  }, []);

  // Sandbox orgs only write to the sandbox ledger. Force that view so Live feed /
  // Approvals / cases are not empty while Env is stuck on Production.
  useEffect(() => {
    if (!sandbox) return;
    if (environment === "sandbox") return;
    setEnvironment("sandbox");
    persistConsoleEnvironment("sandbox");
    window.dispatchEvent(
      new CustomEvent("salanor:console-environment", { detail: "sandbox" }),
    );
  }, [sandbox, environment]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const key = e.key?.toLowerCase();
      if (!key || key !== "m" || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      setTheme(toggleConsoleTheme());
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function toggleSidebar() {
    const next = !collapsed;
    setCollapsed(next);
    window.localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0");
  }

  function onThemeToggle() {
    const next: ConsoleTheme = theme === "dark" ? "light" : "dark";
    applyConsoleTheme(next);
    persistConsoleTheme(next);
    setTheme(next);
  }

  const productTitle = product === "aegis" ? "Aegis" : "Insurance";
  const bankDemo = isBankDemoProfile() && product === "aegis";

  return (
    <div
      className={shell.shell}
      data-console-shell
      data-console-app
      data-ui-profile={bankDemo ? "bank_demo" : undefined}
    >
      <aside
        className={`${shell.sidebar} ${collapsed ? shell.sidebarCollapsed : ""}`}
      >
        <div className={`${shell.brand} ${collapsed ? shell.brandCollapsed : ""}`}>
          {!collapsed ? (
            <Link href="/aegis" className={shell.brandLink}>
              <SalanorLogo
                size={28}
                showWordmark
                sublabel={`${productTitle} console`}
                variant={theme === "dark" ? "white" : "primary"}
              />
            </Link>
          ) : null}
          <button
            type="button"
            className={shell.collapseBtn}
            onClick={toggleSidebar}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <PanelLeftOpen size={18} />
            ) : (
              <PanelLeftClose size={18} />
            )}
          </button>
        </div>

        <div className={shell.sidebarScroll}>
          <nav className={shell.nav} aria-label={`${productTitle} navigation`}>
            {navItems
              .filter((item) => !item.adminOnly || canManageOrg(user.role))
              .filter((item) => !item.sandboxOnly || sandbox != null)
              .map((item) => {
              const Icon = item.icon;
              const active = isNavActive(pathname, item.href);
              const badge =
                item.badgeKey === "approvals" && pendingCount > 0
                  ? pendingCount > 99
                    ? "99+"
                    : String(pendingCount)
                  : null;
              const className = `${shell.navLink} ${active ? shell.navLinkActive : ""}`;
              const inner = (
                <>
                  <Icon className={shell.navIcon} aria-hidden />
                  <span className={shell.navLabel}>{item.label}</span>
                  {badge && !collapsed ? (
                    <span className={shell.navBadge} aria-label={`${badge} pending`}>
                      {badge}
                    </span>
                  ) : null}
                </>
              );
              if (item.external) {
                return (
                  <a
                    key={item.href}
                    href={item.href}
                    className={className}
                    title={collapsed ? item.label : undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {inner}
                  </a>
                );
              }
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={className}
                  title={collapsed ? item.label : undefined}
                >
                  {inner}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Only show a product switcher when more than one product is active.
            Insurance stays status=hidden until connected - never render a dead preview. */}
        {bankDemo || VISIBLE_PLATFORM_PRODUCTS.length <= 1 ? null : (
          <div className={shell.productBlock}>
            {!collapsed ? <p className={shell.productLabel}>Products</p> : null}
            {VISIBLE_PLATFORM_PRODUCTS.map((p) => {
              const active =
                !p.external &&
                (pathname === p.href || pathname.startsWith(`${p.href}/`));
              return p.external ? (
                <a
                  key={p.slug}
                  href={p.href}
                  className={shell.productLink}
                  title={collapsed ? p.name : undefined}
                  target="_blank"
                  rel="noreferrer"
                >
                  {p.name}
                </a>
              ) : (
                <Link
                  key={p.slug}
                  href={p.href}
                  className={`${shell.productLink} ${active ? shell.productLinkActive : ""}`}
                  title={collapsed ? p.name : undefined}
                >
                  {p.name}
                </Link>
              );
            })}
          </div>
        )}
      </aside>

      <div className={shell.main}>
        <header className={shell.topBar}>
          <div className={shell.topBarLeft}>
            <OrgDisplay organization={organization} organizations={organizations} />
            {product === "aegis" && !bankDemo && !sandbox ? (
              <label className={shell.envSwitcher}>
                <span className={shell.envLabel}>Ledger</span>
                <select
                  className={ui.select}
                  aria-label="Ledger lane"
                  title="Live vs test ledger for this organisation (not the free sandbox trial)"
                  value={environment}
                  onChange={(e) => {
                    const next = e.target.value as ConsoleEnvironment;
                    setEnvironment(next);
                    persistConsoleEnvironment(next);
                    window.dispatchEvent(
                      new CustomEvent("salanor:console-environment", {
                        detail: next,
                      }),
                    );
                  }}
                >
                  <option value="production">{environmentLabel("production")}</option>
                  <option value="sandbox">{environmentLabel("sandbox")}</option>
                </select>
              </label>
            ) : null}
          </div>
          <div className={shell.topBarRight}>
            <TopLink href={docsUrl("aegis")} label="Documentation" icon={BookOpen} external />
            {platformStaff ? (
              <TopLink href={PLATFORM_URL} label="Platform Ops" icon={ExternalLink} external />
            ) : null}
            {bankDemo ? null : (
              <TopLink href={MARKETING_URL} label="Marketing" icon={ExternalLink} external />
            )}
            <button
              type="button"
              className={`${ui.btn} ${ui.btnGhost} ${shell.utilityLink}`}
              onClick={onThemeToggle}
              aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
              title={`Theme (${theme}) · press M`}
            >
              {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
            </button>
            <span className={shell.roleBadge}>{user.role}</span>
            <span className={shell.userEmail} title={user.email}>
              {user.email}
            </span>
            <button
              type="button"
              className={`${ui.btn} ${ui.btnSecondary}`}
              onClick={onLogout}
            >
              Log out
            </button>
          </div>
        </header>
        {sandbox ? (
          <div className={shell.sandboxBanner} role="status">
            {sandbox.banner ?? "Sandbox · synthetic data only"}
            {sandbox.days_remaining != null
              ? sandbox.days_remaining === 0
                ? " · expires today"
                : ` · ${sandbox.days_remaining} day${sandbox.days_remaining === 1 ? "" : "s"} left`
              : null}
          </div>
        ) : null}
        {impersonation ? (
          <div className={shell.impersonationBanner} role="status">
            <div>
              <strong>Support impersonation</strong>. Viewing{" "}
              <strong>{impersonation.organization_name}</strong> ({impersonation.organization_slug})
              {" · "}
              acting as <strong>{impersonation.actor_email}</strong>
              {" · "}
              effective role: <strong>{impersonation.effective_role}</strong>
            </div>
            <div className={shell.impersonationActions}>
              <a href={PLATFORM_URL} className={`${ui.btn} ${ui.btnSecondary}`}>
                Platform Ops
              </a>
              <button
                type="button"
                className={`${ui.btn} ${ui.btnPrimary}`}
                onClick={onEndImpersonation}
              >
                Exit impersonation
              </button>
            </div>
          </div>
        ) : null}
        <div className={shell.content}>{children}</div>
      </div>
    </div>
  );
}
