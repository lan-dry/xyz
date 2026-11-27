"use client";

import { Box } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { OpsShell } from "@/components/ops-shell";
import { EmptyStatePanel, ui } from "@/components/ops-ui/ops-ui";
import { usePlatformSession } from "@/hooks/use-platform-session";
import { platformApi } from "@/lib/platform-api";

type SandboxRow = {
  organization_id: string;
  name: string;
  slug: string;
  sandbox_expires_at: string | null;
  sandbox_extensions: number;
  sandbox_archived_at: string | null;
  event_quota_daily: number | null;
  created_at: string;
  active?: boolean;
  status?: "active" | "suspended" | "archived";
};

export default function SandboxesPage() {
  const { email, logout } = usePlatformSession();
  const qc = useQueryClient();
  const [note, setNote] = useState<string | null>(null);

  const list = useQuery({
    queryKey: ["ops", "sandboxes"],
    queryFn: () => platformApi<{ sandboxes: SandboxRow[] }>("/sandboxes"),
  });

  const extend = useMutation({
    mutationFn: (id: string) =>
      platformApi<{ ok?: boolean; message?: string }>(
        `/sandboxes/${encodeURIComponent(id)}/extend`,
        { method: "POST", body: "{}" },
      ),
    onSuccess: (data) => {
      setNote(data.message ?? "Sandbox extended 30 days and reactivated.");
      void qc.invalidateQueries({ queryKey: ["ops", "sandboxes"] });
    },
    onError: (err: Error) => setNote(err.message || "Extend failed."),
  });

  const suspend = useMutation({
    mutationFn: (id: string) =>
      platformApi<{ ok?: boolean; message?: string }>(
        `/sandboxes/${encodeURIComponent(id)}/suspend`,
        { method: "POST", body: "{}" },
      ),
    onSuccess: (data) => {
      setNote(data.message ?? "Sandbox suspended.");
      void qc.invalidateQueries({ queryKey: ["ops", "sandboxes"] });
    },
    onError: (err: Error) => setNote(err.message || "Suspend failed."),
  });

  const resume = useMutation({
    mutationFn: (id: string) =>
      platformApi<{ ok?: boolean; message?: string }>(
        `/sandboxes/${encodeURIComponent(id)}/resume`,
        { method: "POST", body: "{}" },
      ),
    onSuccess: (data) => {
      setNote(data.message ?? "Sandbox resumed.");
      void qc.invalidateQueries({ queryKey: ["ops", "sandboxes"] });
    },
    onError: (err: Error) => setNote(err.message || "Resume failed."),
  });

  const sandboxes = list.data?.sandboxes ?? [];
  const busy = extend.isPending || suspend.isPending || resume.isPending;

  function statusOf(s: SandboxRow): "active" | "suspended" | "archived" {
    if (s.status) return s.status;
    if (s.sandbox_archived_at) return "archived";
    if (s.active === false) return "suspended";
    return "active";
  }

  return (
    <OpsShell
      title="Sandboxes"
      subtitle="Self-serve sandbox organisations. Synthetic data only. Extend, suspend, or resume."
      staffEmail={email}
      onLogout={logout}
    >
      {note ? (
        <div
          role="status"
          style={{
            marginBottom: "1rem",
            padding: "0.75rem 1rem",
            border: "1px solid var(--border, #d5ddd8)",
            borderRadius: 8,
            background: "var(--surface, #f7f9f8)",
            fontSize: 14,
            lineHeight: 1.5,
          }}
        >
          {note}
        </div>
      ) : null}

      {list.isLoading ? (
        <p className={ui.loading}>Loading sandboxes…</p>
      ) : list.isError ? (
        <p role="alert" style={{ color: "#b42318", fontSize: 14 }}>
          {(list.error as Error)?.message || "Could not load sandboxes."}
        </p>
      ) : sandboxes.length === 0 ? (
        <EmptyStatePanel
          icon={Box}
          title="No sandboxes"
          description="Sandboxes appear here after you approve an access request."
        />
      ) : (
        <div className={ui.tableWrap}>
          <table className={ui.table}>
            <thead>
              <tr>
                <th>Name</th>
                <th>Slug</th>
                <th>Status</th>
                <th>Expires</th>
                <th>Extensions</th>
                <th>Quota / day</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {sandboxes.map((s) => {
                const status = statusOf(s);
                return (
                  <tr key={s.organization_id}>
                    <td>{s.name}</td>
                    <td>
                      <code style={{ fontSize: 12 }}>{s.slug}</code>
                    </td>
                    <td>
                      {status === "active"
                        ? "Active"
                        : status === "suspended"
                          ? "Suspended"
                          : "Archived"}
                    </td>
                    <td>{s.sandbox_expires_at?.replace("T", " ").slice(0, 16) ?? "—"}</td>
                    <td>{s.sandbox_extensions}</td>
                    <td>{s.event_quota_daily ?? "—"}</td>
                    <td style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
                      <button
                        type="button"
                        className={`${ui.btn} ${ui.btnSecondary}`}
                        disabled={busy || status === "archived"}
                        onClick={() => extend.mutate(s.organization_id)}
                      >
                        Extend 30 days
                      </button>
                      {status === "suspended" ? (
                        <button
                          type="button"
                          className={`${ui.btn} ${ui.btnPrimary}`}
                          disabled={busy}
                          onClick={() => resume.mutate(s.organization_id)}
                        >
                          Resume
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={`${ui.btn} ${ui.btnSecondary}`}
                          disabled={busy || status !== "active"}
                          onClick={() => suspend.mutate(s.organization_id)}
                        >
                          Suspend
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </OpsShell>
  );
}
