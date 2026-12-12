import React, { useCallback, useEffect, useMemo, useState } from "react";
import { HiEye, HiPencilAlt } from "react-icons/hi";
import Modal from "./Modal";
import ClientAddModal from "./ClientAddModal";
import EditValuationModal from "./EditValuationModal";
import { doc, setDoc } from "firebase/firestore";
import { db } from "../../firebase/Firebase";
import ExcelJS from "exceljs";
import { saveAs } from "file-saver";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const EMPTY_CLIENT = {
  created_date: "",
  valuationFileNo: "",
  clientOrcompanyName: "",
  clientAddress: "",
  clientPhone: "",
  ownerName: "",
  ownerAddress: "",
  ownerPhone: "",
  latlong: "",
  fieldchargeCost: "",
  fmvValue: "",
  amountofBill: "",
  latitude: "",
  longitude: "",
  bankName: "",
  bankBranch: "",
  propertyType: "",
  property_address: "",
  plot_no: "",
};

const EMPTY_FILTERS = {
  search: "",
  dateField: "bookCloseDate", // which date the From/To range applies to
  from: "",
  to: "",
  minReceived: "",
  maxReceived: "",
  payment: "all",
};

const DATE_FIELDS = [
  { value: "bookCloseDate", label: "Book Making Date" },
  { value: "created_date", label: "Created Date" },
];

const PAYMENT_OPTIONS = [
  { value: "all", label: "All" },
  { value: "any", label: "Any amount received" },
  { value: "full", label: "Fully received" },
  { value: "partial", label: "Partially received" },
  { value: "not_received", label: "Not received" },
];

// "1,50,000" -> 150000 ; "" / undefined / "abc" -> null
const toNumber = (v) => {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(String(v).replace(/,/g, "").trim());
  return isNaN(n) ? null : n;
};

const formatAmount = (v) => {
  const n = toNumber(v);
  return n === null ? v || "" : n.toLocaleString("en-IN");
};

// Turns every date format used in the app into "YYYY-MM-DD" so dates
// can be compared as plain strings:
//  - "2026-05-14"            (Book Making Date from <input type="date">)
//  - 1715670000 / 1715670000000 (created_date in seconds or milliseconds)
//  - Firestore Timestamp
const toDayKey = (v) => {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v?.toDate === "function") v = v.toDate();
  else if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  else if (/^\d+$/.test(String(v))) {
    const n = Number(v);
    v = new Date(n < 1e12 ? n * 1000 : n);
  } else v = new Date(v);

  if (!(v instanceof Date) || isNaN(v)) return null;
  const p = (x) => String(x).padStart(2, "0");
  return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
};

const paymentStatus = (row) => {
  const bill = toNumber(row.amountofBill);
  const received = toNumber(row.totalIncome) || 0;
  if (received <= 0) return "not_received";
  if (bill !== null && received >= bill) return "full";
  if (bill !== null) return "partial";
  return "received"; // money received but no bill amount entered
};

const STATUS_STYLE = {
  full: "bg-green-100 text-green-800",
  partial: "bg-amber-100 text-amber-800",
  received: "bg-green-50 text-green-700",
  not_received: "",
};

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function ResponsiveTable({ data = [], onDataChanged }) {
  const rowsPerPage = 10;
  const [currentPage, setCurrentPage] = useState(1);
  const [filters, setFilters] = useState(EMPTY_FILTERS);

  const [isModalOpenClientNew, setIsModalOpenClientNew] = useState(false);
  const [formclient, setformclient] = useState(EMPTY_CLIENT);

  const [selectedRow, setSelectedRow] = useState(null); // "view" modal
  const [editFileNo, setEditFileNo] = useState(null); // "edit" modal

  const setFilter = (key, value) => setFilters((f) => ({ ...f, [key]: value }));
  const clearFilters = () => setFilters(EMPTY_FILTERS);
  const closeEdit = useCallback(() => setEditFileNo(null), []);

  /* ---------------- new client ---------------- */

  function clearFormClient() {
    setformclient(EMPTY_CLIENT);
  }

  async function saveClientInfo() {
    if (!formclient.valuationFileNo.trim()) {
      alert("Please enter the Valuation File No.");
      return false;
    }
    try {
      const valuationDoc = doc(db, "valuation", formclient.valuationFileNo.trim());
      await setDoc(valuationDoc, formclient, { merge: true });
      alert("Successfully created. Please refresh.");
      clearFormClient();
      onDataChanged && onDataChanged();
      return true;
    } catch (e) {
      alert(e);
      return false;
    }
  }

  const handleSubmitNewClient = async (e) => {
    e.preventDefault();
    const ok = await saveClientInfo();
    if (ok) setIsModalOpenClientNew(false);
  };

  /* ---------------- filtering ---------------- */

  const filteredData = useMemo(() => {
    const term = filters.search.trim().toLowerCase();
    const min = toNumber(filters.minReceived);
    const max = toNumber(filters.maxReceived);

    return (data || []).filter((row) => {
      if (term) {
        const haystack = [row.valuationFileNo, row.clientOrcompanyName, row.ownerName]
          .map((v) => String(v || "").toLowerCase())
          .join(" ");
        if (!haystack.includes(term)) return false;
      }

      if (filters.from || filters.to) {
        const day = toDayKey(row[filters.dateField]);
        if (!day) return false;
        if (filters.from && day < filters.from) return false;
        if (filters.to && day > filters.to) return false;
      }

      if (min !== null || max !== null) {
        const received = toNumber(row.totalIncome) ?? 0;
        if (min !== null && received < min) return false;
        if (max !== null && received > max) return false;
      }

      if (filters.payment !== "all") {
        const s = paymentStatus(row);
        if (filters.payment === "any" ? s === "not_received" : s !== filters.payment) return false;
      }

      return true;
    });
  }, [data, filters]);

  const totals = useMemo(() => {
    let bill = 0;
    let received = 0;
    filteredData.forEach((r) => {
      bill += toNumber(r.amountofBill) || 0;
      received += toNumber(r.totalIncome) || 0;
    });
    return { bill, received, due: bill - received };
  }, [filteredData]);

  const activeFilterCount = Object.keys(EMPTY_FILTERS).filter(
    (k) => k !== "dateField" && filters[k] !== EMPTY_FILTERS[k]
  ).length;

  // go back to page 1 whenever the filters change
  useEffect(() => setCurrentPage(1), [filters]);

  /* ---------------- pagination ---------------- */

  const totalPages = Math.max(1, Math.ceil(filteredData.length / rowsPerPage));
  const currentData = filteredData.slice(
    (currentPage - 1) * rowsPerPage,
    currentPage * rowsPerPage
  );

  /* ---------------- excel export (exports what is filtered) ---------------- */

  async function handleExportExcel() {
    try {
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet("Valuations");

      worksheet.columns = [
        { header: "Valuation File No", key: "valuationFileNo", width: 20 },
        { header: "Client Name", key: "clientOrcompanyName", width: 25 },
        { header: "Client Address", key: "clientAddress", width: 30 },
        { header: "Client Phone", key: "clientPhone", width: 18 },
        { header: "Owner Name", key: "ownerName", width: 20 },
        { header: "Owner Address", key: "ownerAddress", width: 30 },
        { header: "Owner Phone", key: "ownerPhone", width: 18 },
        { header: "Bank Name", key: "bankName", width: 30 },
        { header: "Bank Branch", key: "bankBranch", width: 25 },
        { header: "Property Type", key: "propertyType", width: 15 },
        { header: "Property Address", key: "property_address", width: 25 },
        { header: "Plot No", key: "plot_no", width: 15 },
        { header: "LatLong", key: "latlong", width: 15 },
        { header: "Lat", key: "latitude", width: 15 },
        { header: "Long", key: "longitude", width: 15 },
        { header: "FMV Value", key: "fmvValue", width: 15 },
        { header: "Bill Amount", key: "amountofBill", width: 15 },
        { header: "Received Amount", key: "totalIncome", width: 18 },
        { header: "Due Amount", key: "due", width: 15 },
        { header: "Book Making Date", key: "bookCloseDate", width: 18 },
        { header: "Current State", key: "curentState", width: 15 },
        { header: "Maker", key: "initmaker", width: 25 },
        { header: "Checker", key: "initchecker", width: 25 },
        { header: "Init Submit Date", key: "initSubmitDate", width: 18 },
        { header: "Created Date", key: "created_date", width: 20 },
      ];

      worksheet.getRow(1).eachCell((cell) => {
        cell.font = { bold: true };
        cell.alignment = { vertical: "middle", horizontal: "center" };
      });

      filteredData.forEach((item) => {
        const bill = toNumber(item.amountofBill);
        const received = toNumber(item.totalIncome);
        worksheet.addRow({
          valuationFileNo: item.valuationFileNo || "",
          clientOrcompanyName: item.clientOrcompanyName || "",
          clientAddress: item.clientAddress || "",
          clientPhone: item.clientPhone || "",
          ownerName: item.ownerName || "",
          ownerAddress: item.ownerAddress || "",
          ownerPhone: item.ownerPhone || "",
          bankName: item.bankName || "",
          bankBranch: item.bankBranch || "",
          propertyType: item.propertyType || "",
          property_address: item.property_address || "",
          plot_no: item.plot_no || "",
          latlong: item.latlong || "",
          latitude: item.latitude || "",
          longitude: item.longitude || "",
          fmvValue: toNumber(item.fmvValue) ?? (item.fmvValue || ""),
          amountofBill: bill ?? "",
          totalIncome: received ?? "",
          due: bill !== null ? bill - (received || 0) : "",
          bookCloseDate: item.bookCloseDate || "",
          curentState: item.curentState || "",
          initmaker: item.initmaker || "",
          initchecker: item.initchecker || "",
          initSubmitDate: item.initSubmitDate || "",
          created_date: toDayKey(item.created_date) || "",
        });
      });

      const totalRow = worksheet.addRow({
        valuationFileNo: "TOTAL",
        amountofBill: totals.bill,
        totalIncome: totals.received,
        due: totals.due,
      });
      totalRow.font = { bold: true };

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      saveAs(blob, `Valuation_Report_${toDayKey(new Date())}.xlsx`);
    } catch (error) {
      console.error("Excel export error:", error);
    }
  }

  /* ---------------- styles ---------------- */

  const btn =
    "px-3 py-1.5 text-sm bg-green-800 text-white rounded-md hover:bg-green-700 whitespace-nowrap";
  const inputCls =
    "w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm text-black focus:border-green-700 focus:outline-none focus:ring-1 focus:ring-green-700";
  const labelCls = "mb-1 block text-xs font-medium text-gray-600";
  const th = "border text-xs font-semibold uppercase px-2 py-2 whitespace-nowrap text-gray-700";
  const td = "border text-sm px-2 py-1 whitespace-nowrap";
  // the first 4 columns stay fixed while scrolling sideways (on tablets and up)
  const stickyTh = "md:sticky bg-gray-100 z-30";
  const stickyTd = "md:sticky bg-inherit z-20";

  /* ---------------- render ---------------- */

  return (
    <>
      {/* Toolbar + filters */}
      <div className="mb-3 rounded-lg border border-gray-200 bg-white p-3 text-black shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            placeholder="Search by Ref, Client or Owner name"
            value={filters.search}
            onChange={(e) => setFilter("search", e.target.value)}
            className={`${inputCls} min-w-[200px] flex-1`}
          />
          <button onClick={() => setIsModalOpenClientNew(true)} className={btn}>
            Add New
          </button>
          <button onClick={() => (onDataChanged ? onDataChanged() : window.location.reload())} className={btn}>
            Refresh
          </button>
          <button onClick={handleExportExcel} className={btn}>
            Excel
          </button>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-7">
          <div>
            <label className={labelCls}>Filter date by</label>
            <select
              value={filters.dateField}
              onChange={(e) => setFilter("dateField", e.target.value)}
              className={inputCls}
            >
              {DATE_FIELDS.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>From</label>
            <input
              type="date"
              value={filters.from}
              onChange={(e) => setFilter("from", e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>To</label>
            <input
              type="date"
              value={filters.to}
              onChange={(e) => setFilter("to", e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Received amount min</label>
            <input
              type="number"
              min="0"
              placeholder="0"
              value={filters.minReceived}
              onChange={(e) => setFilter("minReceived", e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Received amount max</label>
            <input
              type="number"
              min="0"
              placeholder="Any"
              value={filters.maxReceived}
              onChange={(e) => setFilter("maxReceived", e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Payment status</label>
            <select
              value={filters.payment}
              onChange={(e) => setFilter("payment", e.target.value)}
              className={inputCls}
            >
              {PAYMENT_OPTIONS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <button
              onClick={clearFilters}
              disabled={activeFilterCount === 0}
              className="w-full rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Clear filters{activeFilterCount ? ` (${activeFilterCount})` : ""}
            </button>
          </div>
        </div>
      </div>

      {/* Summary of what is currently shown */}
      <div className="mb-3 grid grid-cols-2 gap-2 text-black md:grid-cols-4">
        {[
          { label: "Files", value: `${filteredData.length} of ${data.length}` },
          { label: "Total Bill Amount", value: totals.bill.toLocaleString("en-IN") },
          { label: "Total Received", value: totals.received.toLocaleString("en-IN") },
          { label: "Due", value: totals.due.toLocaleString("en-IN") },
        ].map((s) => (
          <div key={s.label} className="rounded-lg border border-gray-200 bg-white px-3 py-2 shadow-sm">
            <p className="text-xs text-gray-500">{s.label}</p>
            <p className="text-base font-semibold">{s.value}</p>
          </div>
        ))}
      </div>

      <div className="overflow-x-auto text-black">
        <table className="min-w-full border border-gray-200">
          <thead className="bg-gray-100">
            <tr>
              <th className={`${th} ${stickyTh} left-0 w-[3rem] min-w-[3rem]`}>VIEW</th>
              <th className={`${th} ${stickyTh} left-[3rem] w-[4.5rem] min-w-[4.5rem]`}>EDIT</th>
              <th className={`${th} ${stickyTh} left-[7.5rem] w-[9rem] min-w-[9rem]`}>REF</th>
              <th className={`${th} ${stickyTh} left-[16.5rem] w-[12rem] min-w-[12rem]`}>CLIENT NAME</th>

              <th className={th}>BOOK MAKING DATE</th>
              <th className={th}>BILL AMT</th>
              <th className={th}>RECEIVED AMT</th>
              <th className={th}>ADDRESS</th>
              <th className={th}>FIELD COST</th>
              <th className={th}>FMV VALUE</th>
              <th className={th}>OWNER NAME</th>
              <th className={th}>OWNER ADDRESS</th>
              <th className={th}>OWNER PHONE</th>
              <th className={th}>PRO-TYPE</th>
              <th className={th}>FILES</th>
              <th className={th}>BANK NAME</th>
              <th className={th}>BANK BRANCH</th>
              <th className={th}>LATLONG</th>
              <th className={th}>Lat</th>
              <th className={th}>Long</th>
              <th className={th}>CREATED</th>
            </tr>
          </thead>

          <tbody>
            {currentData.length === 0 && (
              <tr>
                <td colSpan={21} className="px-4 py-8 text-center text-sm text-gray-500">
                  No files match these filters.
                </td>
              </tr>
            )}

            {currentData.map((row, index) => {
              const status = paymentStatus(row);
              return (
                <tr
                  key={row.id || row.valuationFileNo}
                  className={
                    index % 2 === 0 ? "bg-white hover:bg-green-100" : "bg-gray-50 hover:bg-green-100"
                  }
                >
                  <td
                    onClick={() => setSelectedRow(row)}
                    title="View details"
                    className={`${td} ${stickyTd} left-0 w-[3rem] min-w-[3rem] cursor-pointer text-green-800 hover:text-green-900`}
                  >
                    <HiEye size={20} />
                  </td>

                  <td className={`${td} ${stickyTd} left-[3rem] w-[4.5rem] min-w-[4.5rem]`}>
                    <button
                      onClick={() => setEditFileNo(row.valuationFileNo)}
                      className="inline-flex items-center gap-1 rounded-md bg-green-700 px-2 py-0.5 text-xs font-medium text-white hover:bg-green-800"
                    >
                      <HiPencilAlt className="h-4 w-4" />
                      Edit
                    </button>
                  </td>

                  <td className={`${td} ${stickyTd} left-[7.5rem] w-[9rem] min-w-[9rem] font-medium`}>
                    {row.valuationFileNo}
                  </td>

                  <td className={`${td} ${stickyTd} left-[16.5rem] w-[12rem] min-w-[12rem]`}>
                    {row.clientOrcompanyName}
                  </td>

                  <td className={td}>{row.bookCloseDate}</td>
                  <td className={`${td} text-right`}>{formatAmount(row.amountofBill)}</td>
                  <td className={`${td} text-right`}>
                    {row.totalIncome ? (
                      <span className={`rounded px-1.5 py-0.5 ${STATUS_STYLE[status]}`}>
                        {formatAmount(row.totalIncome)}
                      </span>
                    ) : (
                      ""
                    )}
                  </td>
                  <td className={td}>{row.clientAddress}</td>
                  <td className={`${td} text-right`}>{formatAmount(row.fieldchargeCost)}</td>
                  <td className={`${td} text-right`}>{formatAmount(row.fmvValue)}</td>
                  <td className={td}>{row.ownerName}</td>
                  <td className={td}>{row.ownerAddress}</td>
                  <td className={td}>{row.ownerPhone}</td>
                  <td className={td}>{row.propertyType}</td>
                  <td className={td}>
                    {row.files?.map((val, i) => (
                      <a
                        key={i}
                        href={val.fileUrl}
                        className="mr-1 font-semibold text-blue-800 hover:underline"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {val.fileType}
                      </a>
                    ))}
                  </td>
                  <td className={td}>{row.bankName}</td>
                  <td className={td}>{row.bankBranch}</td>
                  <td className={td}>{row.latlong}</td>
                  <td className={td}>{row.latitude}</td>
                  <td className={td}>{row.longitude}</td>
                  <td className={td}>{toDayKey(row.created_date) || ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* New client modal */}
      <ClientAddModal
        isOpen={isModalOpenClientNew}
        onClose={() => {
          setIsModalOpenClientNew(false);
          clearFormClient();
        }}
        formclient={formclient}
        setformclient={setformclient}
        onSubmit={handleSubmitNewClient}
      />

      {/* Edit modal */}
      <EditValuationModal fileNo={editFileNo} onClose={closeEdit} onSaved={onDataChanged} />

      {/* View details modal */}
      <Modal isOpen={!!selectedRow} onClose={() => setSelectedRow(null)} title="Reference Details">
        {selectedRow && (
          <div className="space-y-2 text-sm sm:text-base">
            <p><b>Ref:</b> {selectedRow.valuationFileNo}</p>
            <p><b>Client:</b> {selectedRow.clientOrcompanyName}</p>
            <p><b>Client Add:</b> {selectedRow.clientAddress}</p>
            <p><b>Client Phn:</b> {selectedRow.clientPhone}</p>

            <p><b>Owner Name:</b> {selectedRow.ownerName}</p>
            <p><b>Owner Add:</b> {selectedRow.ownerAddress}</p>
            <p><b>Owner Phn:</b> {selectedRow.ownerPhone}</p>

            <p><b>Property Type:</b> {selectedRow.propertyType}</p>
            <p><b>Lat Long:</b> {selectedRow.latlong}</p>
            <p><b>Bank:</b> {selectedRow.bankName}</p>
            <p><b>Branch:</b> {selectedRow.bankBranch}</p>

            <p><b>Property Address:</b> {selectedRow.property_address}</p>
            <p><b>Plot No:</b> {selectedRow.plot_no}</p>
            <p><b>Field Charge:</b> {selectedRow.fieldchargeCost}</p>
            <p><b>FMV Value:</b> {selectedRow.fmvValue}</p>
            <p><b>Bill Amount:</b> {selectedRow.amountofBill}</p>
            <p><b>Received Amount:</b> {selectedRow.totalIncome}</p>
            <p><b>Book Making Date:</b> {selectedRow.bookCloseDate}</p>

            <p><b>Remarks:</b> {selectedRow.closeRemarks}</p>
            <p>
              <b>Files:</b>{" "}
              {selectedRow.files?.map((val, i) => (
                <a
                  key={i}
                  href={val.fileUrl}
                  className="mr-1 font-semibold text-blue-800 hover:underline"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {val.fileType}
                </a>
              ))}
            </p>

            <p><b>File Maker:</b> {selectedRow.initmaker}</p>
            <p><b>File Checker:</b> {selectedRow.initchecker}</p>
            <p><b>2 Page Maker:</b> {selectedRow.twopageMaker}</p>

            <button
              onClick={() => {
                const fileNo = selectedRow.valuationFileNo;
                setSelectedRow(null);
                setEditFileNo(fileNo);
              }}
              className="mt-3 inline-flex items-center gap-1 rounded-md bg-green-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-green-800"
            >
              <HiPencilAlt className="h-4 w-4" /> Edit this file
            </button>
          </div>
        )}
      </Modal>

      {/* Pagination */}
      <div className="mt-4 flex flex-wrap justify-center space-x-2 text-black">
        <button
          onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
          className="rounded border px-3 py-1 hover:bg-gray-200"
        >
          Prev
        </button>
        {(() => {
          const maxButtons = 5;
          let start = Math.max(currentPage - 2, 1);
          let end = Math.min(start + maxButtons - 1, totalPages);
          if (end - start + 1 < maxButtons) start = Math.max(end - maxButtons + 1, 1);

          const pages = [];
          if (start > 1) pages.push(1);
          if (start > 2) pages.push("...");
          for (let i = start; i <= end; i++) pages.push(i);
          if (end < totalPages - 1) pages.push("...");
          if (end < totalPages) pages.push(totalPages);

          return pages.map((page, index) => (
            <button
              key={index}
              onClick={() => typeof page === "number" && setCurrentPage(page)}
              className={`rounded border px-3 py-1 hover:bg-gray-200 ${
                currentPage === page ? "bg-green-800 text-white hover:bg-green-700" : ""
              }`}
              disabled={page === "..."}
            >
              {page}
            </button>
          ));
        })()}
        <button
          onClick={() => setCurrentPage((prev) => Math.min(prev + 1, totalPages))}
          className="rounded border px-3 py-1 hover:bg-gray-200"
        >
          Next
        </button>
      </div>
    </>
  );
}
