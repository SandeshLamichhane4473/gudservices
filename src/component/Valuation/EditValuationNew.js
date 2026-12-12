import React, { useEffect, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import swal from "sweetalert";
import {
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  collection,
  query,
  where,
  limit,
} from "firebase/firestore";
import { ref, uploadBytesResumable, getDownloadURL } from "firebase/storage";
import { db, storage } from "../../firebase/Firebase";
import { UserAuth } from "../../context/AuthContext";
import {
  HiX,
  HiArrowLeft,
  HiUser,
  HiLocationMarker,
  HiPaperClip,
  HiCurrencyRupee,
  HiChatAlt2,
  HiLockClosed,
} from "react-icons/hi";

/* ------------------------------------------------------------------ */
/* Small UI pieces (kept outside the component so inputs keep focus)   */
/* ------------------------------------------------------------------ */

const inputCls =
  "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm " +
  "focus:border-green-600 focus:outline-none focus:ring-2 focus:ring-green-600/30 " +
  "disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-500";

const btnPrimary =
  "rounded-lg bg-green-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-green-800 disabled:opacity-50";
const btnVerify =
  "rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700";

function Field({ label, children, className = "" }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500">
        {label}
      </span>
      {children}
    </label>
  );
}

function TextInput(props) {
  return <input type="text" {...props} className={inputCls} />;
}

function SelectInput({ options, placeholder = "Choose One", ...props }) {
  return (
    <select {...props} className={inputCls}>
      <option value={placeholder}>{placeholder}</option>
      {options.map((o, i) => (
        <option key={i} value={o}>
          {o}
        </option>
      ))}
    </select>
  );
}

function StatusBadge({ status }) {
  if (status === "verified")
    return <span className="rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-medium text-green-800">Verified</span>;
  if (status && status.endsWith("unverified"))
    return <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">Waiting for verification</span>;
  return <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-600">Not submitted</span>;
}

function MakerChecker({ maker, checker }) {
  return (
    <p className="text-xs text-gray-500">
      Maker: <span className="font-medium text-gray-700">{maker || "—"}</span>
      <span className="mx-2">·</span>
      Checker: <span className="font-medium text-gray-700">{checker || "—"}</span>
    </p>
  );
}

// Same maker/checker rules as before:
// closed -> nothing to do; pending + I made it -> wait; pending + someone else made it -> Verify; otherwise -> Save
function ActionArea({ isClosed, status, pendingValue, maker, userEmail, onSave, onVerify }) {
  if (isClosed)
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-gray-500">
        <HiLockClosed className="h-4 w-4" /> File closed
      </span>
    );
  if (status === pendingValue && maker === userEmail)
    return <span className="text-xs font-medium text-amber-700">Please ask another user to verify</span>;
  if (status === pendingValue)
    return (
      <button onClick={onVerify} className={btnVerify}>
        Verify
      </button>
    );
  return (
    <button onClick={onSave} className={btnPrimary}>
      Save changes
    </button>
  );
}

function Section({ icon: Icon, title, status, children, footer }) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white shadow-sm">
      <header className="flex items-center justify-between gap-3 border-b border-gray-100 px-5 py-3">
        <div className="flex items-center gap-2">
          {Icon && <Icon className="h-5 w-5 text-green-700" />}
          <h2 className="text-sm font-semibold text-gray-800">{title}</h2>
        </div>
        {status !== undefined && <StatusBadge status={status} />}
      </header>
      <div className="p-5">{children}</div>
      {footer && (
        <footer className="flex flex-wrap items-center justify-between gap-3 rounded-b-xl border-t border-gray-100 bg-gray-50 px-5 py-3">
          {footer}
        </footer>
      )}
    </section>
  );
}

const num = (v) => {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(String(v).replace(/,/g, ""));
  return isNaN(n) ? null : n;
};

const PROPERTY_TYPES = ["Land", "Building", "Others", "Vehicle", "Property", "Land&Building"];
const FILE_TYPES = ["Lalpurja", "Naksa", "TwoPage", "Book", "Other"];

/* ------------------------------------------------------------------ */
/* Main component                                                      */
/* ------------------------------------------------------------------ */

/**
 * Works two ways:
 *  - as a page:  <Route path="/new/valuation/:id" element={<EditValuationNew />} />
 *  - in a modal: <EditValuationNew fileNo="ABC-123" isModal onClose={...} onSaved={...} />
 */
export default function EditValuationNew({ fileNo, isModal = false, onClose, onSaved }) {
  const { id: routeId } = useParams();
  const id = fileNo || routeId;
  const { user } = UserAuth();

  const inputRef = useRef(null);

  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [currentBank, setCurrentBank] = useState("Choose One");
  const [bankList, setBanklist] = useState([]);
  const [branchList, setBranchList] = useState([]);
  const [allBankListLongTerm, setAllBankListLongTerm] = useState([]);
  const [currentBranch, setCurrentBranch] = useState("Choose One");
  const [currentPropertyType, setCurrentPropertyType] = useState("Choose One");

  const [currentFileType, setCurrentFileType] = useState("Select One");
  const [valuationFiles, setValuationFiles] = useState([]);
  const [allfileTypeAndUrl, setAllFileTypeAndUrl] = useState([]);
  const [uploadProgress, setUploadProgress] = useState(null);

  const [formclient, setformclient] = useState({
    valuationFileNo: "",
    clientOrcompanyName: "",
    clientAddress: "",
    clientPhone: "",
    ownerName: "",
    ownerAddress: "",
    ownerPhone: "",
    clientMaker: "",
    clientChecker: "",
    clientUpdateStatus: "",
  });

  const [formOther, setFormOther] = useState({
    propertyType: "",
    bankName: "",
    bankBranch: "",
    fieldchargeCost: "",
    latlong: "",
    latitude: "",
    longitude: "",
    property_address: "",
    plot_no: "",
    otherMaker: "",
    otherChecker: "",
    otherUpdateStatus: "",
  });

  const [formCost, setFormCost] = useState({
    totalIncome: "",
    totalExpense: "",
    fmvValue: "",
    amountofBill: "",
    twopageMaker: "",
    bookValue: "",
    bookMaker: "",
    bookCloseDate: "",
    costMaker: "",
    costChecker: "",
    costUpdateStatus: "",
  });

  const [formClose, setFormClose] = useState({
    closeRemarks: "",
    closeMaker: "",
    closeChecker: "",
    closeUpdateStatus: "",
  });

  const isClosed = formClose.closeUpdateStatus === "verified";
  const userEmail = user?.email;

  /* ---------------- load ---------------- */

  useEffect(() => {
    if (!id) return;
    if (!isModal) document.title = id;
    getAllBankInformation();
    load_detail_of_val_fileNo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function getAllBankInformation() {
    try {
      const querySnapshot = await getDocs(collection(db, "bankdetail"));
      const tempdata = [];
      const _bankList = [];
      querySnapshot.forEach((d) => {
        tempdata.push(d.data());
        _bankList.push(d.data().bankName);
      });
      setBanklist(_bankList);
      setAllBankListLongTerm(tempdata.reverse());
    } catch (e) {
      swal(String(e));
    }
  }

  async function load_detail_of_val_fileNo() {
    try {
      const docSnap = await getDoc(doc(db, "valuation", id));
      if (!docSnap.exists()) {
        setNotFound(true);
        return "not_exist";
      }
      const x = docSnap.data();
      const v = (val) => (val === undefined ? "" : val);

      setformclient((prev) => ({
        ...prev,
        valuationFileNo: v(x.valuationFileNo),
        clientOrcompanyName: v(x.clientOrcompanyName),
        clientAddress: v(x.clientAddress),
        clientPhone: v(x.clientPhone),
        ownerName: v(x.ownerName),
        ownerAddress: v(x.ownerAddress),
        ownerPhone: v(x.ownerPhone),
        clientMaker: v(x.clientMaker),
        clientChecker: v(x.clientChecker),
        clientUpdateStatus: v(x.clientUpdateStatus),
      }));

      setFormOther((prev) => ({
        ...prev,
        propertyType: v(x.propertyType),
        bankName: v(x.bankName),
        bankBranch: v(x.bankBranch),
        fieldchargeCost: v(x.fieldchargeCost),
        latlong: v(x.latlong),
        latitude: v(x.latitude),
        longitude: v(x.longitude),
        property_address: v(x.property_address),
        plot_no: v(x.plot_no),
        otherMaker: v(x.otherMaker),
        otherChecker: v(x.otherChecker),
        otherUpdateStatus: v(x.otherUpdateStatus),
      }));

      if (x.propertyType) setCurrentPropertyType(x.propertyType);
      if (x.bankName && x.bankName.trim() !== "") setCurrentBranchFromBank(x.bankBranch, x.bankName);

      setFormCost((prev) => ({
        ...prev,
        totalIncome: v(x.totalIncome),
        totalExpense: v(x.totalExpense),
        fmvValue: v(x.fmvValue),
        amountofBill: v(x.amountofBill),
        twopageMaker: v(x.twopageMaker),
        bookValue: v(x.bookValue),
        bookMaker: v(x.bookMaker),
        bookCloseDate: v(x.bookCloseDate),
        costMaker: v(x.costMaker),
        costChecker: v(x.costChecker),
        costUpdateStatus: v(x.costUpdateStatus),
      }));

      setFormClose((prev) => ({
        ...prev,
        closeRemarks: v(x.closeRemarks),
        closeMaker: v(x.closeMaker),
        closeChecker: v(x.closeChecker),
        closeUpdateStatus: v(x.closeUpdateStatus),
      }));

      setAllFileTypeAndUrl(Array.isArray(x.files) ? x.files : []);
      setNotFound(false);
      return x;
    } catch (e) {
      console.log(e);
      return "not_exist";
    } finally {
      setLoading(false);
    }
  }

  async function setCurrentBranchFromBank(branchName, bankName) {
    try {
      const q = query(collection(db, "bankdetail"), where("bankName", "==", bankName), limit(1));
      const querySnapshot = await getDocs(q);
      if (querySnapshot.empty) return;
      const data = querySnapshot.docs[0].data();
      setCurrentBank(data.bankName);
      setBranchList(data.branchList ? [...data.branchList] : []);
      if (branchName) setCurrentBranch(branchName);
    } catch (e) {
      console.log(e);
    }
  }

  // reload this form and tell the parent (table) that data changed
  function afterSave() {
    load_detail_of_val_fileNo();
    onSaved && onSaved();
  }

  /* ---------------- client section ---------------- */

  async function saveClientInfo() {
    try {
      const obj = {
        valuationFileNo: id,
        clientOrcompanyName: formclient.clientOrcompanyName,
        clientAddress: formclient.clientAddress,
        clientPhone: formclient.clientPhone,
        ownerName: formclient.ownerName,
        ownerAddress: formclient.ownerAddress,
        ownerPhone: formclient.ownerPhone,
        clientMaker: user.email,
        clientChecker: "",
        clientUpdateStatus: "client-unverified",
      };
      await setDoc(doc(db, "valuation", id), obj, { merge: true });
      swal("Success", "Customer details saved. Another user must verify them.", "success");
      afterSave();
    } catch (e) {
      swal(String(e));
    }
  }

  async function verifyClientInfo() {
    try {
      const date = new Date().toLocaleDateString();
      await setDoc(
        doc(db, "valuation", id),
        { clientUpdateStatus: "verified", clientChecker: user.email, initSubmitDate: date },
        { merge: true }
      );
      swal("Verified", "Customer details verified.", "success");
      afterSave();
    } catch (e) {
      swal(String(e));
    }
  }

  /* ---------------- other details section ---------------- */

  async function saveOtherDetail() {
    try {
      const ok = await swal({
        title: "Please confirm your input",
        text:
          "LatLong: " + formOther.latlong +
          "\nBank: " + formOther.bankName +
          "\nBranch: " + formOther.bankBranch +
          "\nField Charge Cost: " + formOther.fieldchargeCost,
        icon: "warning",
        buttons: true,
        dangerMode: true,
      });
      if (!ok) return;

      const v = (val) => (val === undefined ? "" : val);
      const obj = {
        valuationFileNo: id,
        propertyType: v(formOther.propertyType),
        bankName: v(formOther.bankName),
        bankBranch: v(formOther.bankBranch),
        fieldchargeCost: v(formOther.fieldchargeCost),
        latlong: v(formOther.latlong),
        latitude: v(formOther.latitude),
        longitude: v(formOther.longitude),
        property_address: v(formOther.property_address),
        plot_no: v(formOther.plot_no),
        otherMaker: user.email,
        otherChecker: "",
        otherUpdateStatus: "other-unverified",
      };
      await setDoc(doc(db, "valuation", id), obj, { merge: true });
      swal("Success", "Property & bank details saved.", "success");
      afterSave();
    } catch (e) {
      swal(String(e));
    }
  }

  async function verifyOtherDetail() {
    try {
      const date = new Date().toLocaleDateString();
      await setDoc(
        doc(db, "valuation", id),
        { otherUpdateStatus: "verified", otherChecker: user.email, initSubmitDate: date },
        { merge: true }
      );
      swal("Verified", "Property & bank details verified.", "success");
      afterSave();
    } catch (e) {
      swal(String(e));
    }
  }

  const onBankChange = (e) => {
    const value = e.target.value;
    setCurrentBank(value);
    setCurrentBranch("Choose One");
    setFormOther((f) => ({ ...f, bankName: value, bankBranch: "" }));
    if (value === "Choose One") {
      setBranchList([]);
      return;
    }
    const match = allBankListLongTerm.find((b) => b.bankName === value);
    setBranchList(match?.branchList || []);
  };

  /* ---------------- cost section ---------------- */

  async function saveCostInfo() {
    try {
      const ok = await swal({
        title: "Please confirm your input",
        text:
          "Bill Amount: " + formCost.amountofBill +
          "\nReceived Amount: " + formCost.totalIncome +
          "\nBook Making Date: " + formCost.bookCloseDate,
        icon: "warning",
        buttons: true,
        dangerMode: true,
      });
      if (!ok) return;

      const obj = {
        valuationFileNo: id,
        totalIncome: formCost.totalIncome,
        totalExpense: formCost.totalExpense,
        fmvValue: formCost.fmvValue,
        amountofBill: formCost.amountofBill,
        twopageMaker: formCost.twopageMaker,
        bookValue: formCost.bookValue,
        bookMaker: formCost.bookMaker,
        bookCloseDate: formCost.bookCloseDate,
        costMaker: user.email,
        costChecker: "",
        costUpdateStatus: "cost-unverified",
      };
      await setDoc(doc(db, "valuation", id), obj, { merge: true });
      swal("Success", "Cost details saved.", "success");
      afterSave();
    } catch (e) {
      swal(String(e));
    }
  }

  async function verifyCost() {
    try {
      await setDoc(
        doc(db, "valuation", id),
        { costUpdateStatus: "verified", costChecker: user.email },
        { merge: true }
      );
      swal("Verified", "Cost details verified.", "success");
      afterSave();
    } catch (e) {
      swal(String(e));
    }
  }

  /* ---------------- close / remarks section ---------------- */

  async function saveClose() {
    try {
      if (formClose.closeRemarks.trim() === "") return;
      const ok = await swal({
        title: "Please confirm your input",
        text: "Remarks: " + formClose.closeRemarks,
        icon: "warning",
        buttons: true,
        dangerMode: true,
      });
      if (!ok) return;

      const obj = {
        valuationFileNo: id,
        closeRemarks: formClose.closeRemarks + "  " + Date(),
        closeMaker: user.email,
        closeChecker: "",
        closeUpdateStatus: "close-unverified",
      };
      await setDoc(doc(db, "valuation", id), obj, { merge: true });
      swal("Success", "Remarks saved. Once verified, the file will be closed.", "success");
      afterSave();
    } catch (e) {
      swal(String(e));
    }
  }

  async function verifyClose() {
    try {
      await setDoc(
        doc(db, "valuation", id),
        { closeUpdateStatus: "verified", closeChecker: user.email },
        { merge: true }
      );
      swal("Verified", "File has been closed.", "success");
      afterSave();
    } catch (e) {
      swal(String(e));
    }
  }

  /* ---------------- files ---------------- */

  function manageObjectFiles(event) {
    if (currentFileType === "" || currentFileType === "Select One") {
      inputRef.current.value = null;
      swal("Please select the file type first.");
      return;
    }
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    // only one file is uploaded at a time, so keep just the latest pick
    setValuationFiles([{ index: 1, fileType: currentFileType, objectFile: file, fileName: file.name }]);
  }

  function uploadFile(valfileNo, file, name, fileType) {
    if (!file) return;
    const uploadTask = uploadBytesResumable(ref(storage, `valuation/${valfileNo}/${name}`), file);
    setUploadProgress(0);

    uploadTask.on(
      "state_changed",
      (snap) => setUploadProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100)),
      (error) => {
        setUploadProgress(null);
        swal(String(error));
      },
      async () => {
        try {
          const downloadURL = await getDownloadURL(uploadTask.snapshot.ref);
          const docRef = doc(db, "valuation", valfileNo);
          const snap = await getDoc(docRef);
          const files = snap.exists() && Array.isArray(snap.data().files) ? [...snap.data().files] : [];
          files.push({ fileType, fileName: name, fileUrl: downloadURL });
          await updateDoc(docRef, { files });

          if (inputRef.current) inputRef.current.value = null;
          setValuationFiles([]);
          setCurrentFileType("Select One");
          swal("Uploaded", `${name} saved as ${fileType}.`, "success");
          afterSave();
        } catch (e) {
          swal(String(e));
        } finally {
          setUploadProgress(null);
        }
      }
    );
  }

  const handleUpload = () => {
    if (valuationFiles.length !== 1) {
      swal("Please choose a file type and a file first.");
      return;
    }
    const f = valuationFiles[0];
    uploadFile(id, f.objectFile, f.objectFile.name, f.fileType);
  };

  /* ---------------- render ---------------- */

  const bill = num(formCost.amountofBill);
  const received = num(formCost.totalIncome);
  const due = bill !== null ? bill - (received || 0) : null;

  const wrapper = (content) =>
    isModal ? (
      <div className="text-gray-900">{content}</div>
    ) : (
      <div className="min-h-screen w-full bg-gray-50 px-0 py-6 text-gray-900 md:px-8">
        <div className="mx-auto max-w-6xl overflow-hidden rounded-xl border border-gray-200 bg-gray-50 shadow-sm">
          {content}
        </div>
      </div>
    );

  if (!userEmail) return wrapper(<p className="p-8 text-center text-sm text-gray-500">Loading user…</p>);
  if (loading) return wrapper(<p className="p-8 text-center text-sm text-gray-500">Loading file {id}…</p>);
  if (notFound)
    return wrapper(
      <div className="p-8 text-center">
        <p className="text-sm text-gray-600">File “{id}” was not found.</p>
        {isModal && (
          <button onClick={onClose} className={`${btnPrimary} mt-4`}>
            Close
          </button>
        )}
      </div>
    );

  return wrapper(
    <>
      {/* Header */}
      <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-gray-200 bg-white/95 px-5 py-4 backdrop-blur">
        <div>
          {!isModal && (
            <Link to="/new/valuation/" className="mb-1 inline-flex items-center gap-1 text-xs text-green-700 hover:underline">
              <HiArrowLeft className="h-3.5 w-3.5" /> Back to list
            </Link>
          )}
          <p className="text-xs uppercase tracking-wide text-gray-500">Valuation file</p>
          <h1 className="text-xl font-bold">{formclient.valuationFileNo || id}</h1>
          {formclient.clientOrcompanyName && (
            <p className="text-sm text-gray-600">{formclient.clientOrcompanyName}</p>
          )}
        </div>
        <div className="flex items-center gap-3">
          {isClosed ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-gray-800 px-3 py-1 text-xs font-semibold text-white">
              <HiLockClosed className="h-3.5 w-3.5" /> Closed
            </span>
          ) : (
            <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-800">Open</span>
          )}
          {isModal && (
            <button onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-800">
              <HiX className="h-6 w-6" />
            </button>
          )}
        </div>
      </div>

      <div className="space-y-5 p-4 sm:p-6">
        {/* Customer */}
        <Section
          icon={HiUser}
          title="Customer details"
          status={formclient.clientUpdateStatus}
          footer={
            <>
              <MakerChecker maker={formclient.clientMaker} checker={formclient.clientChecker} />
              <ActionArea
                isClosed={isClosed}
                status={formclient.clientUpdateStatus}
                pendingValue="client-unverified"
                maker={formclient.clientMaker}
                userEmail={userEmail}
                onSave={saveClientInfo}
                onVerify={verifyClientInfo}
              />
            </>
          }
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Client name">
              <TextInput disabled={isClosed} value={formclient.clientOrcompanyName} placeholder="Client or company name"
                onChange={(e) => setformclient({ ...formclient, clientOrcompanyName: e.target.value })} />
            </Field>
            <Field label="Client address">
              <TextInput disabled={isClosed} value={formclient.clientAddress} placeholder="Client address"
                onChange={(e) => setformclient({ ...formclient, clientAddress: e.target.value })} />
            </Field>
            <Field label="Client phone">
              <TextInput disabled={isClosed} value={formclient.clientPhone} placeholder="Client phone"
                onChange={(e) => setformclient({ ...formclient, clientPhone: e.target.value })} />
            </Field>
            <Field label="Owner name">
              <TextInput disabled={isClosed} value={formclient.ownerName} placeholder="Owner name"
                onChange={(e) => setformclient({ ...formclient, ownerName: e.target.value })} />
            </Field>
            <Field label="Owner address">
              <TextInput disabled={isClosed} value={formclient.ownerAddress} placeholder="Owner address"
                onChange={(e) => setformclient({ ...formclient, ownerAddress: e.target.value })} />
            </Field>
            <Field label="Owner phone">
              <TextInput disabled={isClosed} value={formclient.ownerPhone} placeholder="Owner phone"
                onChange={(e) => setformclient({ ...formclient, ownerPhone: e.target.value })} />
            </Field>
          </div>
        </Section>

        {/* Property, location & bank */}
        <Section
          icon={HiLocationMarker}
          title="Property, location & bank"
          status={formOther.otherUpdateStatus}
          footer={
            <>
              <MakerChecker maker={formOther.otherMaker} checker={formOther.otherChecker} />
              <ActionArea
                isClosed={isClosed}
                status={formOther.otherUpdateStatus}
                pendingValue="other-unverified"
                maker={formOther.otherMaker}
                userEmail={userEmail}
                onSave={saveOtherDetail}
                onVerify={verifyOtherDetail}
              />
            </>
          }
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Property type">
              <SelectInput disabled={isClosed} options={PROPERTY_TYPES} value={currentPropertyType}
                onChange={(e) => {
                  setCurrentPropertyType(e.target.value);
                  setFormOther({ ...formOther, propertyType: e.target.value });
                }} />
            </Field>
            <Field label="Property address" className="sm:col-span-2">
              <TextInput disabled={isClosed} value={formOther.property_address} placeholder="Property address"
                onChange={(e) => setFormOther({ ...formOther, property_address: e.target.value })} />
            </Field>
            <Field label="Plot no">
              <TextInput disabled={isClosed} value={formOther.plot_no} placeholder="Plot no"
                onChange={(e) => setFormOther({ ...formOther, plot_no: e.target.value })} />
            </Field>
            <Field label="Lat long">
              <TextInput disabled={isClosed} value={formOther.latlong} placeholder="e.g. 27.7172, 85.3240"
                onChange={(e) => setFormOther({ ...formOther, latlong: e.target.value })} />
            </Field>
            <Field label="Field charge cost">
              <TextInput disabled={isClosed} value={formOther.fieldchargeCost} placeholder="Field charge cost"
                onChange={(e) => setFormOther({ ...formOther, fieldchargeCost: e.target.value })} />
            </Field>
            <Field label="Latitude">
              <TextInput disabled={isClosed} value={formOther.latitude} placeholder="Latitude"
                onChange={(e) => setFormOther({ ...formOther, latitude: e.target.value })} />
            </Field>
            <Field label="Longitude">
              <TextInput disabled={isClosed} value={formOther.longitude} placeholder="Longitude"
                onChange={(e) => setFormOther({ ...formOther, longitude: e.target.value })} />
            </Field>
            <div className="hidden lg:block" />
            <Field label="Bank name">
              <SelectInput disabled={isClosed} options={bankList} value={currentBank} onChange={onBankChange} />
            </Field>
            <Field label="Branch name">
              <SelectInput disabled={isClosed} options={branchList} value={currentBranch}
                onChange={(e) => {
                  setCurrentBranch(e.target.value);
                  setFormOther({ ...formOther, bankBranch: e.target.value });
                }} />
            </Field>
          </div>
        </Section>

        {/* Cost */}
        <Section
          icon={HiCurrencyRupee}
          title="Bill, payment & book"
          status={formCost.costUpdateStatus}
          footer={
            <>
              <MakerChecker maker={formCost.costMaker} checker={formCost.costChecker} />
              <ActionArea
                isClosed={isClosed}
                status={formCost.costUpdateStatus}
                pendingValue="cost-unverified"
                maker={formCost.costMaker}
                userEmail={userEmail}
                onSave={saveCostInfo}
                onVerify={verifyCost}
              />
            </>
          }
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="FMV value">
              <TextInput disabled={isClosed} value={formCost.fmvValue} placeholder="FMV value"
                onChange={(e) => setFormCost({ ...formCost, fmvValue: e.target.value })} />
            </Field>
            <Field label="Bill amount">
              <TextInput disabled={isClosed} inputMode="decimal" value={formCost.amountofBill} placeholder="Bill amount"
                onChange={(e) => setFormCost({ ...formCost, amountofBill: e.target.value })} />
            </Field>
            <Field label="Received amount (from customer)">
              <TextInput disabled={isClosed} inputMode="decimal" value={formCost.totalIncome} placeholder="Received amount"
                onChange={(e) => setFormCost({ ...formCost, totalIncome: e.target.value })} />
            </Field>
            <Field label="Book making date">
              <TextInput disabled={isClosed} type="date" value={formCost.bookCloseDate}
                onChange={(e) => setFormCost({ ...formCost, bookCloseDate: e.target.value })} />
            </Field>
            <Field label="Two page maker">
              <TextInput disabled={isClosed} value={formCost.twopageMaker} placeholder="Two page maker"
                onChange={(e) => setFormCost({ ...formCost, twopageMaker: e.target.value })} />
            </Field>
            <Field label="Book maker">
              <TextInput disabled={isClosed} value={formCost.bookMaker} placeholder="Book maker"
                onChange={(e) => setFormCost({ ...formCost, bookMaker: e.target.value })} />
            </Field>
          </div>

          {bill !== null && (
            <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 rounded-lg bg-gray-50 px-4 py-2 text-sm">
              <span>Bill: <b>{bill.toLocaleString("en-IN")}</b></span>
              <span>Received: <b>{(received || 0).toLocaleString("en-IN")}</b></span>
              <span className={due > 0 ? "text-amber-700" : "text-green-700"}>
                Due: <b>{due.toLocaleString("en-IN")}</b>
              </span>
            </div>
          )}
        </Section>

        {/* Files */}
        <Section icon={HiPaperClip} title="Files">
          <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-3">
            <Field label="File type">
              <SelectInput disabled={isClosed} placeholder="Select One" options={FILE_TYPES} value={currentFileType}
                onChange={(e) => setCurrentFileType(e.target.value)} />
            </Field>
            <Field label="Choose file">
              <input
                type="file"
                ref={inputRef}
                disabled={isClosed}
                onChange={manageObjectFiles}
                className="block w-full text-sm text-gray-700 file:mr-3 file:rounded-lg file:border-0 file:bg-green-50 file:px-3 file:py-2 file:text-sm file:font-medium file:text-green-800 hover:file:bg-green-100"
              />
            </Field>
            <div>
              <button onClick={handleUpload} disabled={isClosed || uploadProgress !== null} className={`${btnPrimary} w-full`}>
                {uploadProgress !== null ? `Uploading… ${uploadProgress}%` : "Upload file"}
              </button>
            </div>
          </div>

          <div className="mt-5 overflow-hidden rounded-lg border border-gray-200">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-4 py-2 w-12">#</th>
                  <th className="px-4 py-2">Type</th>
                  <th className="px-4 py-2">File name</th>
                  <th className="px-4 py-2 w-24"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {allfileTypeAndUrl.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-4 text-center text-gray-500">No files uploaded yet.</td>
                  </tr>
                )}
                {allfileTypeAndUrl.map((f, index) => (
                  <tr key={index} className="hover:bg-gray-50">
                    <td className="px-4 py-2 text-gray-500">{index + 1}</td>
                    <td className="px-4 py-2">
                      <span className="rounded bg-green-50 px-2 py-0.5 text-xs font-medium text-green-800">{f.fileType}</span>
                    </td>
                    <td className="max-w-xs truncate px-4 py-2" title={f.fileName}>{f.fileName}</td>
                    <td className="px-4 py-2">
                      <a href={f.fileUrl} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-blue-700 hover:underline">
                        Open
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        {/* Remarks / close */}
        <Section
          icon={HiChatAlt2}
          title="Closing remarks"
          status={formClose.closeUpdateStatus}
          footer={
            <>
              <MakerChecker maker={formClose.closeMaker} checker={formClose.closeChecker} />
              <ActionArea
                isClosed={isClosed}
                status={formClose.closeUpdateStatus}
                pendingValue="close-unverified"
                maker={formClose.closeMaker}
                userEmail={userEmail}
                onSave={saveClose}
                onVerify={verifyClose}
              />
            </>
          }
        >
          <Field label="Remarks (verifying these closes the file)">
            <textarea
              rows={3}
              disabled={isClosed}
              value={formClose.closeRemarks}
              placeholder="Write closing remarks…"
              onChange={(e) => setFormClose({ ...formClose, closeRemarks: e.target.value })}
              className={inputCls}
            />
          </Field>
        </Section>
      </div>
    </>
  );
}