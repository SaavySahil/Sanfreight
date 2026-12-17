"use client";

import { useEffect } from "react";

/**
 * Wires the legacy ContactPopin / ApplyPopin markup (present in every
 * scraped page shell, no <form> element) to the Sanfreight CMS.
 * The legacy bundle posts these to a dead WordPress AJAX endpoint, so
 * submit clicks are intercepted in the capture phase before it sees them.
 *
 * Contact -> POST {cmsBase}/api/enquiries   (JSON, website_hp honeypot)
 * Apply   -> POST {cmsBase}/api/applications (multipart: job_id?, name,
 *            email, phone, cover_letter, resume file, website_hp)
 */
export default function CmsForms({ cmsBase }: { cmsBase: string }) {
  useEffect(() => {
    const base = cmsBase.replace(/\/$/, "");

    // Honeypot: invisible to humans, bots that fill every field trip it.
    document
      .querySelectorAll<HTMLElement>(
        ".module-contact-popin .form, .module-apply-popin .form",
      )
      .forEach((form) => {
        if (form.querySelector('input[name="website_hp"]')) return;
        const hp = document.createElement("input");
        hp.type = "text";
        hp.name = "website_hp";
        hp.tabIndex = -1;
        hp.autocomplete = "off";
        hp.setAttribute("aria-hidden", "true");
        hp.style.cssText =
          "position:absolute;left:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;";
        form.appendChild(hp);
      });

    function field(popin: Element, id: string): string {
      const el = popin.querySelector<HTMLInputElement | HTMLTextAreaElement>(
        `#${id}`,
      );
      return el?.value.trim() ?? "";
    }

    function phone(popin: Element, id: string): string {
      const prefix =
        popin.querySelector<HTMLSelectElement>(".phone-prefix")?.value ?? "";
      const number = field(popin, id);
      return number ? `${prefix} ${number}`.trim() : "";
    }

    function honeypot(popin: Element): string {
      return (
        popin.querySelector<HTMLInputElement>('input[name="website_hp"]')
          ?.value ?? ""
      );
    }

    function setStatus(
      popin: Element,
      button: HTMLButtonElement,
      message: string,
      isError: boolean,
    ) {
      let status = popin.querySelector<HTMLElement>(".sf-cms-status");
      if (!status) {
        status = document.createElement("p");
        status.className = "sf-cms-status aeonik ts-xs";
        status.setAttribute("aria-live", "polite");
        status.style.cssText = "margin-top:12px;line-height:1.5;";
        button.insertAdjacentElement("afterend", status);
      }
      status.style.color = isError ? "#b00020" : "inherit";
      status.textContent = message;
      if (isError) {
        // Keep the existing mailto route as the fallback.
        const link = document.createElement("a");
        link.href = "mailto:sales@sanfreightintl.com";
        link.textContent = "sales@sanfreightintl.com";
        status.append(" You can also email us at ", link, ".");
      }
    }

    function showSuccess(popin: Element) {
      const form = popin.querySelector<HTMLElement>(".form");
      const success = popin.querySelector<HTMLElement>(".success");
      if (form && success) {
        form.style.display = "none";
        success.style.display = "flex";
      }
    }

    async function submit(
      kind: "contact" | "apply",
      popin: Element,
      button: HTMLButtonElement,
    ) {
      if (button.dataset.sfSubmitting) return;

      const prefix = kind === "contact" ? "contact" : "apply";
      // Legacy labels: firstName = "Surname", lastName = "Name".
      const surname = field(popin, `${prefix}-firstName`);
      const firstName = field(popin, `${prefix}-lastName`);
      const name = `${firstName} ${surname}`.trim();
      const email = field(popin, `${prefix}-email`);
      const message = field(popin, `${prefix}-message`);

      if (!name || !email || !message) {
        setStatus(
          popin,
          button,
          "Please fill in your name, email and message.",
          true,
        );
        return;
      }

      button.dataset.sfSubmitting = "true";
      button.disabled = true;
      const label = button.querySelector("span");
      const originalLabel = label?.textContent ?? "";
      if (label) label.textContent = "Sending…";
      setStatus(popin, button, "", false);

      try {
        let res: Response;
        if (kind === "contact") {
          res = await fetch(`${base}/api/enquiries`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name,
              email,
              phone: phone(popin, "contact-phoneNumber"),
              company: field(popin, "contact-company"),
              subject: "Website contact enquiry",
              message,
              website_hp: honeypot(popin),
            }),
          });
        } else {
          const data = new FormData();
          const jobId =
            document.querySelector<HTMLElement>("[data-cms-job-id]")?.dataset
              .cmsJobId;
          if (jobId) data.set("job_id", jobId);
          data.set("name", name);
          data.set("email", email);
          data.set("phone", phone(popin, "apply-phoneNumber"));
          data.set("cover_letter", message);
          data.set("website_hp", honeypot(popin));
          const cv =
            popin.querySelector<HTMLInputElement>("#apply-cv")?.files?.[0];
          if (cv) data.set("resume", cv);
          res = await fetch(`${base}/api/applications`, {
            method: "POST",
            body: data,
          });
        }
        if (!res.ok) throw new Error(`CMS responded ${res.status}`);
        showSuccess(popin);
        setStatus(
          popin,
          button,
          kind === "contact"
            ? "Thank you, your enquiry has been sent successfully."
            : "Thank you, your application has been sent successfully.",
          false,
        );
      } catch {
        setStatus(
          popin,
          button,
          "Sorry, sending failed. Please try again.",
          true,
        );
      } finally {
        delete button.dataset.sfSubmitting;
        button.disabled = false;
        if (label) label.textContent = originalLabel;
      }
    }

    function onClick(event: MouseEvent) {
      const target = event.target as Element | null;
      if (!target?.closest) return;

      // After a successful send the legacy success panel is shown; when its
      // Close/Back button is used, restore the form for the next open.
      // (Not intercepted: the legacy bundle still closes the popin.)
      const successBtn = target.closest(
        ".module-contact-popin .success button, .module-apply-popin .success button",
      );
      if (successBtn) {
        const popin = successBtn.closest(
          ".module-contact-popin, .module-apply-popin",
        );
        window.setTimeout(() => {
          const form = popin?.querySelector<HTMLElement>(".form");
          const success = popin?.querySelector<HTMLElement>(".success");
          if (form) form.style.display = "";
          if (success) success.style.display = "";
        }, 600);
        return;
      }

      const contactBtn = target.closest<HTMLButtonElement>(
        ".module-contact-popin .form button.cta-small",
      );
      const applyBtn = target.closest<HTMLButtonElement>(
        ".module-apply-popin .form button.cta-small.submit",
      );
      const button = contactBtn ?? applyBtn;
      if (!button) return;
      const popin = button.closest(
        ".module-contact-popin, .module-apply-popin",
      );
      if (!popin) return;

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      void submit(contactBtn ? "contact" : "apply", popin, button);
    }

    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [cmsBase]);

  return null;
}
