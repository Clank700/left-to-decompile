import { useEffect, useRef, useState } from "react";
import { copyText, OnX } from "./ui";
import "./contact.css";

/** Stands in for a mailto link, which does nothing in a browser without a mail app. */
export default function Contact({ href, close }: { href: string; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [copied, set] = useState<boolean>();
  useEffect(() => { if (!box.current!.open) box.current!.showModal(); }, []);
  const link = new URL(href), to = decodeURIComponent(link.pathname);
  const subject = link.searchParams.get("subject") ?? "Left to Decompile", body = link.searchParams.get("body") ?? "";
  // Spaces as %20: Outlook shows a plus sign as it is.
  const query = (values: Record<string, string>) => Object.entries(values).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  return (
    <dialog ref={box} className="write" aria-labelledby="write" onClose={close} onClick={(e) => { if (e.target === box.current) box.current.close(); }}>
      <div>
        <h2 id="write">Write to us</h2>
        <p className="address">{to}</p>
        <button type="button" autoFocus onClick={() => void copyText(to).then(set)}>{copied ? "Copied" : "Copy address"}</button>
        <p role="status" className={copied === false ? "bad" : "sr"}>{copied === false ? "Your browser blocked copying. Select the address above instead." : copied ? "Copied" : ""}</p>
        <div className="row">
          <a className="button quiet" target="_blank" rel="noreferrer" href={`https://mail.google.com/mail/?${query({ view: "cm", fs: "1", to, su: subject, body })}`}>Write in Gmail</a>
          <a className="button quiet" target="_blank" rel="noreferrer" href={`https://outlook.live.com/mail/0/deeplink/compose?${query({ to, subject, body })}`}>Write in Outlook</a>
          <a className="button quiet" data-direct href={href}>Use mail app</a>
        </div>
        <p className="muted">Gmail and Outlook open in a new tab with this filled in. You can change it before you send it:</p>
        <pre>{`${subject}${body && `\n\n${body.trim()}`}`}</pre>
        <p className="muted">No email? <OnX /></p>
        <button type="button" className="quiet" onClick={() => box.current!.close()}>Close</button>
      </div>
    </dialog>
  );
}
