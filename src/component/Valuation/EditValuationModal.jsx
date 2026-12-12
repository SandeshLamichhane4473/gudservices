import React, { useEffect } from "react";
// Adjust this path if EditValuationNew.jsx lives in a different folder
import EditValuationNew from "./EditValuationNew";

/**
 * Full-height modal that shows the edit form for one valuation file.
 * Pass fileNo = null to keep it closed.
 */
export default function EditValuationModal({ fileNo, onClose, onSaved }) {
  useEffect(() => {
    if (!fileNo) return;

    const onKey = (e) => {
      // let SweetAlert handle Escape first if one of its dialogs is open
      if (document.querySelector(".swal-overlay--show-modal")) return;
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden"; // stop the page behind from scrolling

    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [fileNo, onClose]);

  if (!fileNo) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-2 sm:p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[96vh] w-full max-w-6xl overflow-y-auto rounded-xl bg-gray-50 shadow-2xl">
        <EditValuationNew key={fileNo} fileNo={fileNo} isModal onClose={onClose} onSaved={onSaved} />
      </div>
    </div>
  );
}
