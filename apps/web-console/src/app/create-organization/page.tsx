"use client";

import { useRouter } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { PlatformAuthAside } from "@/components/auth/platform-auth-aside";
import { idApi } from "@/lib/id-api";
import { MARKETING_URL } from "@/lib/site-urls";
import type { MeResponse } from "@/lib/types";

import styles from "../login/login.module.css";

function slugFromName(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base.length > 0 ? base : "organization";
}

export default function CreateOrganizationPage() {
  return (
    <Suspense fallback={<CreateOrgFallback />}>
      <CreateOrganizationForm />
    </Suspense>
  );
}

function CreateOrgFallback() {
  return (
    <div className={styles.shell}>
      <div className={styles.formPanel}>
        <p style={{ color: "var(--text-muted)" }}>Loading…</p>
      </div>
    </div>
  );
}

function CreateOrganizationForm() {
  const router = useRouter();
  const [companyName, setCompanyName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const meQuery = useQuery({
    queryKey: ["id", "me"],
    queryFn: () => idApi<MeResponse>("/auth/me"),
    retry: false,
  });

  const suggestedSlug = useMemo(() => slugFromName(companyName), [companyName]);
  const allowSelfServe =
    meQuery.data?.capabilities?.allow_self_serve_org_create === true;

  useEffect(() => {
    if (!slugTouched && companyName) {
      setSlug(suggestedSlug);
    }
  }, [companyName, suggestedSlug, slugTouched]);

  useEffect(() => {
    if (meQuery.isError) {
      router.replace("/login?return=/create-organization");
    }
  }, [meQuery.isError, router]);

  if (meQuery.isPending) {
    return <CreateOrgFallback />;
  }

  const alreadyHasOrg = Boolean(meQuery.data && !meQuery.data.needs_organization);
  const email = meQuery.data?.account.email ?? "";
  const requestAccessUrl = `${MARKETING_URL.replace(/\/$/, "")}/request-access`;

  if (!allowSelfServe) {
    return (
      <div className={styles.shell}>
        <PlatformAuthAside
          title="Organisation creation is closed"
          description="Self-serve create is off. Request a sandbox, or ask Salanor Ops to provision your organisation."
        />
        <div className={styles.formPanel}>
          <div className={styles.card}>
            <h2>Request access instead</h2>
            <p className={styles.cardSub}>
              Signed in as <strong>{email}</strong>. New organisations need Ops approval.
              Sandboxes come from the access request form; production organisations are
              created by Salanor Ops.
            </p>
            <p style={{ margin: "1rem 0" }}>
              <a className={styles.submit} href={requestAccessUrl}>
                Request a sandbox
              </a>
            </p>
            <p className={styles.footer}>
              <a href="/aegis" className={styles.footerLink}>
                Back to console
              </a>
            </p>
          </div>
        </div>
      </div>
    );
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await idApi<MeResponse>("/orgs/create", {
        method: "POST",
        body: JSON.stringify({
          organization_name: companyName.trim(),
          organization_slug: slug.trim() || undefined,
        }),
      });
      router.replace("/aegis");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create organization");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={styles.shell}>
      <PlatformAuthAside
        title={alreadyHasOrg ? "Add another organisation" : "Start a sandbox organisation"}
        description={
          alreadyHasOrg
            ? "Creates a disposable sandbox (synthetic data, quotas, expiry). Not a production organisation."
            : "Creates a disposable sandbox workspace. Production organisations are created by Ops after approval."
        }
      />
      <div className={styles.formPanel}>
        <div className={styles.card}>
          <h2>Create sandbox organisation</h2>
          <p className={styles.cardSub}>
            Signed in as <strong>{email}</strong>. This is a sandbox only: synthetic data,
            daily quotas, and a 30-day clock.
          </p>
          <form onSubmit={onSubmit}>
            <label className={styles.field}>
              <span>Company name</span>
              <input
                className={styles.input}
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Meridian Clearing"
                required
                autoFocus
              />
            </label>
            <label className={styles.field}>
              <span>URL slug</span>
              <input
                className={styles.input}
                type="text"
                value={slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(e.target.value);
                }}
                placeholder="meridian-clearing"
                pattern="[a-z0-9-]+"
              />
            </label>
            {error ? <p className={styles.error}>{error}</p> : null}
            <button type="submit" className={styles.submit} disabled={loading || !companyName.trim()}>
              {loading ? "Creating…" : "Create sandbox"}
            </button>
          </form>
          <p className={styles.footer}>
            {alreadyHasOrg ? (
              <a href="/aegis" className={styles.footerLink}>
                Back to console
              </a>
            ) : (
              <>
                Have an invite?{" "}
                <a href="/login" className={styles.footerLink}>
                  Sign in and open your invite link
                </a>
              </>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
