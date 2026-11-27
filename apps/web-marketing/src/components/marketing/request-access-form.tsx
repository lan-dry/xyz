"use client";

import { useCallback, useRef, useState, type FormEvent } from "react";

import styles from "./contact-form.module.css";

const USE_CASE_MIN = 8;

export function RequestAccessForm() {
  const gotchaRef = useRef<HTMLInputElement>(null);
  const [workEmail, setWorkEmail] = useState("");
  const [company, setCompany] = useState("");
  const [role, setRole] = useState("");
  const [country, setCountry] = useState("");
  const [useCase, setUseCase] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);

  const useCaseLen = useCase.trim().length;
  const useCaseShort = useCaseLen > 0 && useCaseLen < USE_CASE_MIN;
  const incomplete =
    !workEmail.trim() ||
    !company.trim() ||
    !role.trim() ||
    !country.trim() ||
    useCaseLen < USE_CASE_MIN;

  const onSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      setAttempted(true);
      setFeedback(null);
      const gaps = [
        !workEmail.trim() ? "work email" : null,
        !company.trim() ? "company" : null,
        !role.trim() ? "role" : null,
        !country.trim() ? "country" : null,
        useCase.trim().length < USE_CASE_MIN ? `use case (${USE_CASE_MIN} characters minimum)` : null,
      ].filter(Boolean) as string[];
      if (gaps.length > 0) {
        setStatus("error");
        setFeedback(`Please complete: ${gaps.join(", ")}.`);
        return;
      }
      // Never treat a filled honeypot as success (Chrome autofills name=website).
      // Only send website when the obscure honeypot is filled by a bot script.
      const honeypot = gotchaRef.current?.value?.trim() ?? "";
      setStatus("loading");
      try {
        const res = await fetch("/api/access-request", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            work_email: workEmail,
            company,
            role,
            country,
            use_case: useCase,
            website: honeypot,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          message?: string;
          error?: string;
        };
        if (res.ok && data.ok) {
          setStatus("success");
          setFeedback(data.message ?? "Request received. We will email you when your sandbox is ready.");
          setWorkEmail("");
          setCompany("");
          setRole("");
          setCountry("");
          setUseCase("");
          setAttempted(false);
          return;
        }
        setStatus("error");
        setFeedback(data.message ?? data.error ?? "Could not send the request.");
      } catch {
        setStatus("error");
        setFeedback("Network error. Try again in a moment.");
      }
    },
    [workEmail, company, role, country, useCase],
  );

  const busy = status === "loading";
  const done = status === "success";

  if (done) {
    return (
      <div className={styles.form} role="status">
        <p className={`${styles.feedback} ${styles.feedbackSuccess}`}>
          {feedback ?? "Request received. We will email you when your sandbox is ready."}
        </p>
        <p className={styles.feedback}>
          A Salanor admin must approve the request before you get an invite. Sandboxes use synthetic
          data only.
        </p>
        <button
          type="button"
          className={styles.submit}
          onClick={() => {
            setStatus("idle");
            setFeedback(null);
          }}
        >
          Submit another request
        </button>
      </div>
    );
  }

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate>
      <p className={styles.feedback}>
        All fields are required. Personal email domains such as Gmail or Yahoo are not accepted.
      </p>
      <div className={styles.honeypot} aria-hidden="true">
        <label htmlFor="access-hp-x9">Leave blank</label>
        <input
          ref={gotchaRef}
          id="access-hp-x9"
          name="hp_x9"
          type="text"
          tabIndex={-1}
          autoComplete="new-password"
          data-1p-ignore
          data-lpignore="true"
        />
      </div>
      <label className={styles.field}>
        <span className={styles.label}>
          Work email <span className={styles.requiredMark} aria-hidden="true">*</span>
        </span>
        <input
          className={styles.input}
          type="email"
          required
          autoComplete="email"
          aria-required="true"
          value={workEmail}
          onChange={(e) => setWorkEmail(e.target.value)}
        />
      </label>
      <label className={styles.field}>
        <span className={styles.label}>
          Company <span className={styles.requiredMark} aria-hidden="true">*</span>
        </span>
        <input
          className={styles.input}
          type="text"
          required
          maxLength={120}
          aria-required="true"
          value={company}
          onChange={(e) => setCompany(e.target.value)}
        />
      </label>
      <label className={styles.field}>
        <span className={styles.label}>
          Role <span className={styles.requiredMark} aria-hidden="true">*</span>
        </span>
        <input
          className={styles.input}
          type="text"
          required
          maxLength={80}
          aria-required="true"
          value={role}
          onChange={(e) => setRole(e.target.value)}
        />
      </label>
      <label className={styles.field}>
        <span className={styles.label}>
          Country <span className={styles.requiredMark} aria-hidden="true">*</span>
        </span>
        <input
          className={styles.input}
          type="text"
          required
          maxLength={80}
          aria-required="true"
          value={country}
          onChange={(e) => setCountry(e.target.value)}
        />
      </label>
      <label className={styles.field}>
        <span className={styles.label}>
          Use case <span className={styles.requiredMark} aria-hidden="true">*</span>
        </span>
        <textarea
          className={styles.textarea}
          required
          rows={4}
          maxLength={2000}
          minLength={USE_CASE_MIN}
          aria-required="true"
          aria-describedby="use-case-hint"
          value={useCase}
          onChange={(e) => setUseCase(e.target.value)}
        />
        <span
          id="use-case-hint"
          className={`${styles.fieldHint} ${useCaseShort || (attempted && useCaseLen < USE_CASE_MIN) ? styles.fieldHintWarn : ""}`}
        >
          {useCaseLen < USE_CASE_MIN
            ? `${USE_CASE_MIN - useCaseLen} more character${USE_CASE_MIN - useCaseLen === 1 ? "" : "s"} needed (${useCaseLen}/${USE_CASE_MIN} minimum)`
            : `${useCaseLen} characters`}
        </span>
      </label>
      <button className={styles.submit} type="submit" disabled={busy || incomplete}>
        {busy ? "Sending…" : "Request access"}
      </button>
      {feedback && status === "error" ? (
        <p className={`${styles.feedback} ${styles.feedbackError}`} role="status">
          {feedback}
        </p>
      ) : null}
      <p className={styles.feedback}>Sandboxes use synthetic data only.</p>
    </form>
  );
}
