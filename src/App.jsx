import React, { useState, useEffect, useMemo } from 'react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, onAuthStateChanged, signInWithCustomToken } from 'firebase/auth';
import { getFirestore, doc, addDoc, updateDoc, onSnapshot, collection, serverTimestamp, query, orderBy, deleteDoc } from 'firebase/firestore';
import {
  FileText, Plus, Users, X, Printer, Banknote, Trash2, Search, AlertCircle,
  Save, Clock, FilePlus, ChevronRight, Activity, TrendingUp,
  CreditCard, CheckCircle, BarChart2, Package, Receipt,
  Calendar, DollarSign, PieChart, Stethoscope
} from 'lucide-react';

// ─── Firebase Configuration ────────────────────────────────────────────────────
const appId = 'dentopiece-lab';
const firebaseConfig = {
  apiKey:            'AIzaSyBONBCwsfErnAqZCk9LDK1OvKY0apRJ4-A',
  authDomain:        'dental-manager-842f6.firebaseapp.com',
  projectId:         'dental-manager-842f6',
  storageBucket:     'dental-manager-842f6.firebasestorage.app',
  messagingSenderId: '443735629602',
  appId:             '1:443735629602:web:7c53da03c52a3fd6708f7b',
};
const initialAuthToken = null;
// ─────────────────────────────────────────────────────────────────────────────

// ─── Constants ─────────────────────────────────────────────────────────────────
const BANK_DETAILS = {
  bankName: 'HSBC Amanah Bank',
  accountName: 'Muhammad Nur Izham Bin Khairuddin',
  accountNumber: '041-004896-025',
};

const COMPANY_DETAILS = {
  name: 'DENTOPIECE LAB SOLUTION',
  address: 'NO 23, JALAN GAPI 5A/10, SEKSYEN 5, ANTARA GAPI, 48200 SERENDAH, SELANGOR',
  phone: '013-2615897',
};

const TREATMENT_TYPES = [
  { code: '01', name: 'Crown & Bridge' },
  { code: '02', name: 'Removable Prosthetics' },
  { code: '03', name: 'Implant Solutions' },
  { code: '04', name: 'Digital Services' },
  { code: '05', name: 'Miscellaneous Supply' },
];

const RESTORATION_MODES = [
  { code: '01', name: 'Fixed Prosthesis' },
  { code: '02', name: 'Removable Complete Prosthesis' },
  { code: '03', name: 'Removable Partial Prosthesis' },
  { code: '04', name: 'Implant Surgical Guide' },
  { code: '05', name: 'Implant Prosthesis' },
  { code: '06', name: 'Miscellaneous' },
];

// Smart pairing: each Treatment Type maps to its valid Restoration Modes.
// Prevents nonsensical invoice codes (e.g. Crown & Bridge + Removable Prosthesis).
const TYPE_MODE_MAP = {
  '01': ['01', '05'],                         // Crown & Bridge        → Fixed, Implant Prosthesis
  '02': ['02', '03'],                         // Removable Prosthetics → Complete, Partial
  '03': ['04', '05'],                         // Implant Solutions     → Guide, Implant Prosthesis
  '04': ['01', '02', '03', '04', '05', '06'], // Digital Services      → all (output can vary)
  '05': ['01', '02', '03', '04', '05', '06'], // Miscellaneous Supply  → all
};

// Returns only the Restoration Modes valid for a given Treatment Type code.
const getFilteredModes = (typeCode) =>
  RESTORATION_MODES.filter((m) => (TYPE_MODE_MAP[typeCode] || []).includes(m.code));

// Returns the first valid Restoration Mode code for a given Treatment Type.
const getDefaultMode = (typeCode) => getFilteredModes(typeCode)[0]?.code || '01';

const CASE_STATUSES = ['Received', 'In Progress', 'Quality Check', 'Shipped', 'Completed'];
const PAYMENT_METHODS = ['Bank Transfer', 'Cash', 'Online Banking', 'Cheque'];

// ─── Helpers ───────────────────────────────────────────────────────────────────
const formatCurrency = (amount) =>
  new Intl.NumberFormat('en-MY', { style: 'currency', currency: 'MYR' }).format(amount || 0);

const formatDate = (timestamp) => {
  if (!timestamp) return '-';
  const d = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
  return new Intl.DateTimeFormat('en-MY', { day: '2-digit', month: 'short', year: 'numeric' }).format(d);
};

const getMonthKey = (ts) => {
  if (!ts) return '';
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const getMonthLabel = (ts) => {
  if (!ts) return '';
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return new Intl.DateTimeFormat('en-MY', { month: 'short', year: 'numeric' }).format(d);
};

const numberToWordsMYR = (num) => {
  const units = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
  const teens = ['Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const numToString = (n) => {
    if (n === 0) return '';
    if (n < 10) return units[n];
    if (n < 20) return teens[n - 10];
    if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 !== 0 ? ' ' + units[n % 10] : '');
    if (n < 1000) return units[Math.floor(n / 100)] + ' Hundred ' + numToString(n % 100).trim();
    if (n < 1000000) return numToString(Math.floor(n / 1000)) + ' Thousand ' + numToString(n % 1000).trim();
    if (n < 1000000000) return numToString(Math.floor(n / 1000000)) + ' Million ' + numToString(n % 1000000).trim();
    return numToString(Math.floor(n / 1000000000)) + ' Billion ' + numToString(n % 1000000000).trim();
  };
  const [ringgitStr, senStr] = parseFloat(num).toFixed(2).split('.');
  const ringgit = parseInt(ringgitStr, 10);
  const sen = parseInt(senStr, 10);
  let words = '';
  if (ringgit > 0) {
    const billions = Math.floor(ringgit / 1000000000);
    const millions = Math.floor((ringgit % 1000000000) / 1000000);
    const thousands = Math.floor((ringgit % 1000000) / 1000);
    const remaining = ringgit % 1000;
    if (billions > 0) words += numToString(billions) + ' Billion ';
    if (millions > 0) words += numToString(millions) + ' Million ';
    if (thousands > 0) words += numToString(thousands) + ' Thousand ';
    if (remaining > 0) words += numToString(remaining);
    words = words.trim() + ' Ringgit';
  } else {
    words = 'Zero Ringgit';
  }
  if (sen > 0) {
    if (ringgit > 0) words += ' and ';
    words += numToString(sen).trim() + ' Sen';
  }
  return words.trim() + ' Only.';
};

// ─── Shared UI Components ─────────────────────────────────────────────────────
const Field = ({ label, value, onChange, type = 'text', required, placeholder, disabled, isSelect, options, isTextarea, className = '' }) => (
  <div className={`flex flex-col gap-1 ${className}`}>
    <label className="text-xs font-bold text-gray-500 uppercase tracking-wide">
      {label}{required && <span className="text-red-400 ml-1">*</span>}
    </label>
    {isTextarea ? (
      <textarea value={value} onChange={onChange} placeholder={placeholder} rows={3}
        className="p-2.5 text-sm border border-gray-200 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-white" />
    ) : isSelect ? (
      <select value={value} onChange={onChange} disabled={disabled}
        className={`p-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400 ${disabled ? 'bg-gray-50 text-gray-400 border-gray-100' : 'border-gray-200 bg-white'}`}>
        {options?.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    ) : (
      <input type={type} value={value} onChange={onChange} required={required} placeholder={placeholder} disabled={disabled}
        className={`p-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400 ${disabled ? 'bg-gray-50 text-gray-400 border-gray-100 cursor-not-allowed' : 'border-gray-200 bg-white'}`} />
    )}
  </div>
);

const StatusBadge = ({ status }) => {
  const styles = {
    'Active': 'bg-emerald-100 text-emerald-700',
    'Completed': 'bg-slate-100 text-slate-600',
    'Pending': 'bg-amber-100 text-amber-700',
    'Received': 'bg-sky-100 text-sky-700',
    'In Progress': 'bg-indigo-100 text-indigo-700',
    'Quality Check': 'bg-violet-100 text-violet-700',
    'Shipped': 'bg-orange-100 text-orange-700',
    'Paid': 'bg-emerald-100 text-emerald-700',
    'Partial': 'bg-amber-100 text-amber-700',
    'Unpaid': 'bg-red-100 text-red-700',
  };
  return (
    <span className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ${styles[status] || 'bg-gray-100 text-gray-600'}`}>
      {status}
    </span>
  );
};

const StatCard = ({ icon: Icon, label, value, sub, color = 'indigo' }) => {
  const gradients = {
    indigo: 'from-indigo-900 to-indigo-700',
    green: 'from-emerald-600 to-emerald-500',
    amber: 'from-amber-500 to-amber-400',
    red: 'from-red-600 to-red-500',
    blue: 'from-blue-700 to-blue-500',
    slate: 'from-slate-600 to-slate-500',
  };
  return (
    <div className={`rounded-xl p-5 bg-gradient-to-br ${gradients[color]} text-white shadow-md`}>
      <div className="flex justify-between items-start mb-3">
        <span className="text-xs font-bold uppercase tracking-wider opacity-80">{label}</span>
        <Icon className="w-5 h-5 opacity-60" />
      </div>
      <div className="text-2xl font-bold mb-1">{value}</div>
      {sub && <div className="text-xs opacity-70">{sub}</div>}
    </div>
  );
};

// ─── Main App ─────────────────────────────────────────────────────────────────
export default function App() {
  // Firebase
  const [dbInstance, setDbInstance] = useState(null);
  const [user, setUser] = useState(null);

  // Data Collections
  const [patients, setPatients] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [treatments, setTreatments] = useState([]);
  const [payments, setPayments] = useState([]);

  // UI State
  const [activeTab, setActiveTab] = useState('patients');
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [treatmentFilter, setTreatmentFilter] = useState('all');

  // Patient Form
  const [pForm, setPForm] = useState({ name: '', patientId: '', mobile: '', status: 'Active', notes: '' });

  // Treatment Form
  const [showTForm, setShowTForm] = useState(false);
  const [tForm, setTForm] = useState({ patientId: '', caseType: '01', restorationMode: '01', shade: '', material: '', toothNumbers: '', dueDate: '', status: 'Received', notes: '' });

  // Payment Form
  const [showPayForm, setShowPayForm] = useState(false);
  const [payForm, setPayForm] = useState({ invoiceId: '', amountPaid: '', paymentDate: new Date().toISOString().split('T')[0], paymentMethod: 'Bank Transfer', notes: '' });

  // Invoice Form (preserved from original)
  const [currentInvoiceId, setCurrentInvoiceId] = useState(null);
  const [currentInvoiceVersion, setCurrentInvoiceVersion] = useState(1);
  const [invoiceItems, setInvoiceItems] = useState([{ description: '', unitPrice: 0.0, qty: 1 }]);
  const [selectedTypeCode, setSelectedTypeCode] = useState('01');
  const [selectedModeCode, setSelectedModeCode] = useState('01');
  const [invoiceRemarks, setInvoiceRemarks] = useState('Payment due 30 days upon receipt.');

  // ── 1. Init Firebase ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!Object.keys(firebaseConfig).length) return;
    const _app = initializeApp(firebaseConfig);
    const _auth = getAuth(_app);
    const _db = getFirestore(_app);
    setDbInstance(_db);
    const init = async () => {
      try {
        if (initialAuthToken) await signInWithCustomToken(_auth, initialAuthToken);
        else await signInAnonymously(_auth);
      } catch (e) { console.error(e); }
    };
    init();
    const unsub = onAuthStateChanged(_auth, setUser);
    return () => unsub();
  }, []);

  // ── 2. Fetch All Collections ──────────────────────────────────────────────────
  useEffect(() => {
    if (!user || !dbInstance) return;
    const base = (col) => collection(dbInstance, 'artifacts', appId, 'users', user.uid, col);
    const q = (col) => query(base(col), orderBy('createdAt', 'desc'));
    const unsubs = [
      onSnapshot(q('patients'), (s) => setPatients(s.docs.map((d) => ({ id: d.id, ...d.data() }))), console.error),
      onSnapshot(q('invoices'), (s) => setInvoices(s.docs.map((d) => ({ id: d.id, ...d.data() }))), console.error),
      onSnapshot(q('treatments'), (s) => setTreatments(s.docs.map((d) => ({ id: d.id, ...d.data() }))), console.error),
      onSnapshot(q('payments'), (s) => setPayments(s.docs.map((d) => ({ id: d.id, ...d.data() }))), console.error),
    ];
    return () => unsubs.forEach((u) => u());
  }, [user, dbInstance]);

  // ── Computed Data ─────────────────────────────────────────────────────────────
  const paymentsByInvoice = useMemo(() => {
    const map = {};
    payments.forEach((p) => { map[p.invoiceId] = (map[p.invoiceId] || 0) + (p.amountPaid || 0); });
    return map;
  }, [payments]);

  const getInvoiceStatus = (inv) => {
    const paid = paymentsByInvoice[inv.id] || 0;
    const bal = (inv.totalAmount || 0) - paid;
    if (bal <= 0) return 'Paid';
    if (paid > 0) return 'Partial';
    return 'Unpaid';
  };

  const patientStats = useMemo(() => {
    const stats = {};
    patients.forEach((p) => {
      const pInv = invoices.filter((i) => i.patientId === p.id);
      const pTreat = treatments.filter((t) => t.patientId === p.id);
      const totalBilled = pInv.reduce((s, i) => s + (i.totalAmount || 0), 0);
      const totalPaid = pInv.reduce((s, i) => s + (paymentsByInvoice[i.id] || 0), 0);
      stats[p.id] = {
        invoiceCount: pInv.length,
        treatmentCount: pTreat.length,
        totalBilled,
        totalPaid,
        outstanding: totalBilled - totalPaid,
      };
    });
    return stats;
  }, [patients, invoices, treatments, paymentsByInvoice]);

  const reportData = useMemo(() => {
    const totalRevenue = invoices.reduce((s, i) => s + (i.totalAmount || 0), 0);
    const totalCollected = payments.reduce((s, p) => s + (p.amountPaid || 0), 0);
    const activePatients = patients.filter((p) => p.status === 'Active').length;
    const activeCases = treatments.filter((t) => t.status !== 'Completed').length;

    const monthMap = {};
    invoices.forEach((inv) => {
      const key = getMonthKey(inv.createdAt);
      const label = getMonthLabel(inv.createdAt);
      if (key) {
        if (!monthMap[key]) monthMap[key] = { label, revenue: 0, count: 0 };
        monthMap[key].revenue += inv.totalAmount || 0;
        monthMap[key].count++;
      }
    });
    const monthly = Object.entries(monthMap)
      .sort((a, b) => b[0].localeCompare(a[0]))
      .slice(0, 6)
      .map(([, v]) => v);

    const topPatients = patients
      .map((p) => ({ ...p, ...(patientStats[p.id] || {}) }))
      .sort((a, b) => (b.totalBilled || 0) - (a.totalBilled || 0))
      .slice(0, 5);

    return {
      totalRevenue, totalCollected,
      outstanding: totalRevenue - totalCollected,
      activePatients, activeCases, monthly, topPatients,
    };
  }, [invoices, payments, patients, treatments, patientStats]);

  // ── Firebase Helpers ──────────────────────────────────────────────────────────
  const dbCol = (col) => user && dbInstance ? collection(dbInstance, 'artifacts', appId, 'users', user.uid, col) : null;
  const dbDocRef = (col, id) => user && dbInstance ? doc(dbInstance, 'artifacts', appId, 'users', user.uid, col, id) : null;

  // ── Patient Handlers ──────────────────────────────────────────────────────────
  const handleAddPatient = async (e) => {
    e.preventDefault();
    if (!user || !dbInstance) return;
    const fid = String(pForm.patientId).trim().padStart(4, '0').slice(-4);
    await addDoc(dbCol('patients'), {
      patientName: pForm.name, patientId: fid, mobileNumber: pForm.mobile,
      status: pForm.status, notes: pForm.notes,
      createdAt: serverTimestamp(),
    });
    setPForm({ name: '', patientId: '', mobile: '', status: 'Active', notes: '' });
  };

  const handleDeletePatient = async (id) => {
    if (!window.confirm('Delete this patient record?')) return;
    await deleteDoc(dbDocRef('patients', id));
    if (selectedPatient?.id === id) { setSelectedPatient(null); setActiveTab('patients'); }
  };

  const handleUpdatePatientStatus = async (patientId, currentStatus) => {
    const next = currentStatus === 'Active' ? 'Completed' : 'Active';
    await updateDoc(dbDocRef('patients', patientId), { status: next });
  };

  // ── Treatment Handlers ────────────────────────────────────────────────────────
  const handleAddTreatment = async (e) => {
    e.preventDefault();
    if (!user || !dbInstance || !tForm.patientId) return;
    const patient = patients.find((p) => p.id === tForm.patientId);
    await addDoc(dbCol('treatments'), {
      patientId: tForm.patientId, patientName: patient?.patientName || '',
      patientRefId: patient?.patientId || '', caseType: tForm.caseType,
      restorationMode: tForm.restorationMode, shade: tForm.shade,
      material: tForm.material, toothNumbers: tForm.toothNumbers,
      dueDate: tForm.dueDate, status: tForm.status, notes: tForm.notes,
      createdAt: serverTimestamp(),
    });
    setTForm({ patientId: '', caseType: '01', restorationMode: getDefaultMode('01'), shade: '', material: '', toothNumbers: '', dueDate: '', status: 'Received', notes: '' });
    setShowTForm(false);
  };

  const handleUpdateTreatmentStatus = async (id, currentStatus) => {
    const idx = CASE_STATUSES.indexOf(currentStatus);
    const next = CASE_STATUSES[Math.min(idx + 1, CASE_STATUSES.length - 1)];
    await updateDoc(dbDocRef('treatments', id), { status: next });
  };

  const handleDeleteTreatment = async (id) => {
    if (!window.confirm('Delete this treatment case?')) return;
    await deleteDoc(dbDocRef('treatments', id));
  };

  // ── Payment Handlers ──────────────────────────────────────────────────────────
  const handleAddPayment = async (e) => {
    e.preventDefault();
    if (!user || !dbInstance || !payForm.invoiceId) return;
    const inv = invoices.find((i) => i.id === payForm.invoiceId);
    await addDoc(dbCol('payments'), {
      invoiceId: payForm.invoiceId, invoiceNumber: inv?.invoiceNumber || payForm.invoiceId,
      patientId: inv?.patientId || '', patientName: inv?.patientName || '',
      amountPaid: parseFloat(payForm.amountPaid),
      paymentDate: payForm.paymentDate, paymentMethod: payForm.paymentMethod,
      notes: payForm.notes, createdAt: serverTimestamp(),
    });
    setPayForm({ invoiceId: '', amountPaid: '', paymentDate: new Date().toISOString().split('T')[0], paymentMethod: 'Bank Transfer', notes: '' });
    setShowPayForm(false);
  };

  const handleDeletePayment = async (id) => {
    if (!window.confirm('Delete this payment record?')) return;
    await deleteDoc(dbDocRef('payments', id));
  };

  // ── Invoice Handlers (original, preserved) ────────────────────────────────────
  const formatInvoiceNumber = (type, mode, patId, ver) =>
    `${type}-${mode}-${String(patId).padStart(4, '0').slice(-4)}-${String(ver).padStart(2, '0')}`;

  const handleCreateInvoice = (patient) => {
    setSelectedPatient(patient);
    const pInv = invoices.filter((i) => i.patientId === patient.id);
    const maxVer = pInv.reduce((m, i) => Math.max(m, i.invoiceVersion || 0), 0);
    setCurrentInvoiceId(null);
    setCurrentInvoiceVersion(maxVer + 1);
    setInvoiceItems([{ description: '', unitPrice: 0, qty: 1 }]);
    setInvoiceRemarks('Payment due 30 days upon receipt.');
    setSelectedTypeCode('01');
    setSelectedModeCode(getDefaultMode('01'));
    setActiveTab('invoice');
  };

  const handleNewInvoice = () => {
    const pInv = invoices.filter((i) => i.patientId === selectedPatient?.id);
    const maxVer = pInv.reduce((m, i) => Math.max(m, i.invoiceVersion || 0), 0);
    setCurrentInvoiceId(null);
    setCurrentInvoiceVersion(maxVer + 1);
    setInvoiceItems([{ description: '', unitPrice: 0, qty: 1 }]);
    setInvoiceRemarks('Payment due 30 days upon receipt.');
  };

  const handleLoadInvoice = (inv) => {
    setCurrentInvoiceId(inv.id);
    setInvoiceItems(inv.items || []);
    setInvoiceRemarks(inv.remarks || '');
    setSelectedTypeCode(inv.typeCode);
    setSelectedModeCode(inv.modeCode);
    setCurrentInvoiceVersion(inv.invoiceVersion || 1);
  };

  const handleSaveInvoice = async () => {
    if (!user || !dbInstance || !selectedPatient) return;
    const invNumber = formatInvoiceNumber(selectedTypeCode, selectedModeCode, selectedPatient.patientId, currentInvoiceVersion);
    const data = {
      patientId: selectedPatient.id, patientName: selectedPatient.patientName,
      patientRefId: selectedPatient.patientId, invoiceNumber: invNumber,
      typeCode: selectedTypeCode, modeCode: selectedModeCode,
      invoiceVersion: currentInvoiceVersion, items: invoiceItems,
      remarks: invoiceRemarks,
      totalAmount: invoiceItems.reduce((s, i) => s + i.qty * i.unitPrice, 0),
      updatedAt: serverTimestamp(),
    };
    if (currentInvoiceId) {
      await updateDoc(dbDocRef('invoices', currentInvoiceId), data);
    } else {
      const ref = await addDoc(dbCol('invoices'), { ...data, createdAt: serverTimestamp() });
      setCurrentInvoiceId(ref.id);
    }
  };

  const handleDeleteInvoice = async (e, invId) => {
    e.stopPropagation();
    if (!window.confirm('Delete this invoice?')) return;
    await deleteDoc(dbDocRef('invoices', invId));
    if (currentInvoiceId === invId) handleNewInvoice();
  };

  const handleInvoiceItemChange = (i, field, val) => {
    const items = [...invoiceItems];
    if (field === 'qty') items[i][field] = parseInt(val) || 0;
    else if (field === 'unitPrice') items[i][field] = parseFloat(val) || 0;
    else items[i][field] = val;
    setInvoiceItems(items);
  };

  const handlePrint = () => {
    const content = document.getElementById('printable-invoice');
    if (!content) return;
    const win = window.open('', '_blank', 'width=1024,height=800');
    if (!win) { alert('Please allow pop-ups to print.'); return; }
    win.document.write(`<!DOCTYPE html><html><head><title>Invoice_${selectedPatient?.patientName?.replace(/\s+/g, '_') || ''}</title>
      <script src="https://cdn.tailwindcss.com"><\/script>
      <style>
        @page{size:A4;margin:0}
        body{margin:0;background:#525252;display:flex;justify-content:center;padding:40px;font-family:ui-sans-serif,system-ui,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
        #printable-invoice{display:flex!important;flex-direction:column;width:210mm;min-height:297mm;background:white;box-shadow:0 25px 50px -12px rgba(0,0,0,.25);padding:20mm}
        @media print{body{padding:0;background:white}#printable-invoice{box-shadow:none;margin:0;width:210mm;height:297mm}}
      </style></head><body>${content.outerHTML}
      <script>window.onload=()=>setTimeout(()=>window.print(),1000)<\/script></body></html>`);
    win.document.close();
  };

  // ── Computed for Invoice Tab ───────────────────────────────────────────────────
  const invoiceTotal = invoiceItems.reduce((s, i) => s + i.qty * i.unitPrice, 0);
  const invoiceNumber = selectedPatient
    ? formatInvoiceNumber(selectedTypeCode, selectedModeCode, selectedPatient.patientId, currentInvoiceVersion)
    : 'N/A';
  const invoiceDate = new Date().toLocaleDateString('en-MY', { year: 'numeric', month: 'long', day: '2-digit' });
  const patientInvoices = selectedPatient ? invoices.filter((i) => i.patientId === selectedPatient.id) : [];
  const filteredPatients = patients.filter(
    (p) =>
      p.patientName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.patientId.includes(searchQuery)
  );
  const filteredTreatments = treatmentFilter === 'all'
    ? treatments
    : treatments.filter((t) => t.status === treatmentFilter);

  // ── Navigation ────────────────────────────────────────────────────────────────
  const tabs = [
    { id: 'patients', label: 'Patients', icon: Users },
    { id: 'treatments', label: 'Treatments', icon: Package },
    { id: 'invoice', label: 'Invoices', icon: FileText },
    { id: 'payments', label: 'Payments', icon: CreditCard },
    { id: 'reports', label: 'Reports', icon: BarChart2 },
  ];

  // ─── Printable Invoice (original, preserved) ──────────────────────────────────
  const PrintableInvoice = () => {
    if (!selectedPatient) return null;
    return (
      <div id="printable-invoice" className="hidden flex-col w-[210mm] h-[297mm] bg-white text-black p-[20mm] mx-auto font-sans">
        <div className="flex justify-between items-start border-b-2 border-gray-800 pb-6 mb-8">
          <div className="w-1/2">
            <h1 className="text-3xl font-bold text-gray-900 tracking-tight">{COMPANY_DETAILS.name}</h1>
            <p className="text-sm text-gray-600 mt-2 leading-snug uppercase max-w-[300px]">{COMPANY_DETAILS.address}</p>
            <p className="text-sm text-gray-600 font-semibold mt-1">Tel: {COMPANY_DETAILS.phone}</p>
          </div>
          <div className="text-right">
            <h2 className="text-5xl font-extrabold text-gray-200 tracking-widest">INVOICE</h2>
            <div className="mt-4">
              <p className="text-sm text-gray-500 uppercase tracking-wide">Invoice No</p>
              <p className="text-xl font-bold text-gray-900">{invoiceNumber}</p>
            </div>
            <div className="mt-2">
              <p className="text-sm text-gray-500 uppercase tracking-wide">Date</p>
              <p className="text-lg font-medium text-gray-900">{invoiceDate}</p>
            </div>
          </div>
        </div>
        <div className="flex justify-between gap-8 mb-8">
          <div className="w-1/2">
            <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Bill To</h3>
            <p className="text-lg font-bold text-gray-900">{selectedPatient.patientName}</p>
            <p className="text-sm text-gray-600">ID: {selectedPatient.patientId}</p>
            <p className="text-sm text-gray-600">Mobile: {selectedPatient.mobileNumber}</p>
          </div>
        </div>
        <div className="flex-grow">
          <table className="w-full mb-8">
            <thead>
              <tr className="border-b-2 border-gray-800">
                <th className="py-2 text-left text-xs uppercase font-bold text-gray-600">Description</th>
                <th className="py-2 text-right text-xs uppercase font-bold text-gray-600 w-24">Price</th>
                <th className="py-2 text-center text-xs uppercase font-bold text-gray-600 w-16">Qty</th>
                <th className="py-2 text-right text-xs uppercase font-bold text-gray-600 w-32">Total</th>
              </tr>
            </thead>
            <tbody className="text-sm">
              {invoiceItems.map((item, idx) => (
                <tr key={idx} className="border-b border-gray-200">
                  <td className="py-3 text-gray-800 font-medium">{item.description}</td>
                  <td className="py-3 text-right text-gray-600">{formatCurrency(item.unitPrice)}</td>
                  <td className="py-3 text-center text-gray-600">{item.qty}</td>
                  <td className="py-3 text-right font-bold text-gray-900">{formatCurrency(item.unitPrice * item.qty)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-auto break-inside-avoid">
          <div className="flex justify-end mb-6">
            <div className="w-1/2 border-t border-gray-200 pt-4">
              <div className="flex justify-between py-1 text-gray-600">
                <span className="text-sm">Subtotal</span>
                <span className="font-medium">{formatCurrency(invoiceTotal)}</span>
              </div>
              <div className="flex justify-between py-2 mt-2 border-t-2 border-gray-800 text-xl font-bold text-gray-900">
                <span>Total Due</span>
                <span>{formatCurrency(invoiceTotal)}</span>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-8 border-t border-gray-300 pt-6">
            <div>
              <p className="text-xs text-gray-500 uppercase font-bold mb-1">Amount in Words</p>
              <p className="text-sm italic text-gray-800 capitalize mb-4">{numberToWordsMYR(invoiceTotal)}</p>
              <p className="text-xs text-gray-500 uppercase font-bold mb-1">Remarks</p>
              <p className="text-sm text-gray-700 whitespace-pre-line">{invoiceRemarks}</p>
            </div>
            <div>
              <h4 className="font-bold text-gray-900 mb-2 text-sm uppercase">Payment Details</h4>
              <div className="text-sm text-gray-600 bg-gray-50 p-3 rounded">
                <div className="grid grid-cols-[90px_1fr] gap-y-1">
                  <span className="text-gray-500">Bank:</span>
                  <span className="font-medium text-gray-900">{BANK_DETAILS.bankName}</span>
                  <span className="text-gray-500">Acc Name:</span>
                  <span className="font-medium text-gray-900">{BANK_DETAILS.accountName}</span>
                  <span className="text-gray-500">Acc No:</span>
                  <span className="font-bold text-gray-900">{BANK_DETAILS.accountNumber}</span>
                </div>
              </div>
              <p className="text-right text-[10px] text-gray-400 mt-4 uppercase">
                Computer generated invoice. No signature required.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // ─────────────────────────────────────────────────────────────────────────────
  //  RENDER
  // ─────────────────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-slate-50 font-sans text-gray-900">
      <PrintableInvoice />

      {/* ── App Header ──────────────────────────────────────────────────────── */}
      <header className="bg-indigo-900 text-white shadow-xl sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 py-4 flex justify-between items-center">
          <div className="flex items-center gap-3">
            <div className="bg-white/10 p-2 rounded-lg">
              <Activity className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">Dentopiece Lab Solution</h1>
              <p className="text-xs text-indigo-300 uppercase tracking-wider">Patient & Case Management System</p>
            </div>
          </div>
          {user && (
            <span className="text-xs bg-emerald-500/20 border border-emerald-400/30 px-3 py-1 rounded-full text-emerald-300 font-medium">
              ● Connected
            </span>
          )}
        </div>
        {/* Tab Navigation */}
        <div className="max-w-7xl mx-auto px-4">
          <div className="flex gap-1 overflow-x-auto">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-4 py-3 text-sm font-medium whitespace-nowrap transition-all border-b-2 ${
                  activeTab === tab.id
                    ? 'border-white text-white'
                    : 'border-transparent text-indigo-300 hover:text-white hover:border-indigo-400'
                }`}
              >
                <tab.icon className="w-4 h-4" />
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-8">

        {/* ══════════════════════════════════════════════════════════════════════
            TAB 1 — PATIENTS
        ══════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'patients' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">

            {/* Register Form */}
            <div className="lg:col-span-1">
              <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 sticky top-28">
                <h2 className="font-bold text-gray-800 mb-5 flex items-center gap-2">
                  <Plus className="w-5 h-5 text-indigo-600" /> Register Patient
                </h2>
                <form onSubmit={handleAddPatient} className="space-y-4">
                  <Field label="Full Name" value={pForm.name}
                    onChange={(e) => setPForm({ ...pForm, name: e.target.value })} required placeholder="e.g. Klinik Gigi Baru" />
                  <Field label="Patient ID (Ref)" value={pForm.patientId}
                    onChange={(e) => setPForm({ ...pForm, patientId: e.target.value })} required placeholder="e.g. 0042" />
                  <p className="text-xs text-gray-400 -mt-2">Last 4 digits used in invoice code</p>
                  <Field label="Mobile Number" type="tel" value={pForm.mobile}
                    onChange={(e) => setPForm({ ...pForm, mobile: e.target.value })} required placeholder="e.g. 012-3456789" />
                  <Field label="Status" isSelect value={pForm.status}
                    onChange={(e) => setPForm({ ...pForm, status: e.target.value })}
                    options={[{ value: 'Active', label: 'Active' }, { value: 'Pending', label: 'Pending' }, { value: 'Completed', label: 'Completed' }]} />
                  <Field label="Notes" isTextarea value={pForm.notes}
                    onChange={(e) => setPForm({ ...pForm, notes: e.target.value })} placeholder="Additional notes..." />
                  <button type="submit"
                    disabled={!pForm.name || !pForm.patientId || !pForm.mobile}
                    className="w-full bg-indigo-900 hover:bg-indigo-800 text-white font-semibold py-3 rounded-lg shadow transition-colors disabled:opacity-40">
                    Register Patient
                  </button>
                </form>
              </div>
            </div>

            {/* Patient List */}
            <div className="lg:col-span-2 space-y-4">
              <div className="flex items-center gap-3 bg-white p-3.5 rounded-xl border border-gray-100 shadow-sm">
                <Search className="w-4 h-4 text-gray-400 flex-shrink-0" />
                <input type="text" placeholder="Search by name or ID..."
                  className="w-full text-sm outline-none bg-transparent"
                  value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
              </div>
              <div className="space-y-3">
                {filteredPatients.map((p) => {
                  const st = patientStats[p.id] || {};
                  return (
                    <div key={p.id} className="bg-white rounded-xl border border-gray-100 shadow-sm hover:shadow-md transition-shadow p-5">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                        <div className="flex-1">
                          <div className="flex items-center gap-2 flex-wrap mb-1">
                            <h3 className="font-bold text-gray-900">{p.patientName}</h3>
                            <button onClick={() => handleUpdatePatientStatus(p.id, p.status)}
                              disabled={p.status === 'Pending'} title="Click to toggle status" className="cursor-pointer">
                              <StatusBadge status={p.status} />
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-4 text-xs text-gray-500 mt-1">
                            <span>ID: <span className="font-mono font-semibold text-gray-700">{p.patientId}</span></span>
                            <span>📱 {p.mobileNumber}</span>
                          </div>
                          <div className="flex flex-wrap gap-2 mt-3">
                            <span className="bg-indigo-50 text-indigo-700 px-2 py-1 rounded-md text-xs font-medium">
                              📄 {st.invoiceCount || 0} Invoices
                            </span>
                            <span className="bg-slate-50 text-slate-700 px-2 py-1 rounded-md text-xs font-medium">
                              🔬 {st.treatmentCount || 0} Cases
                            </span>
                            <span className="bg-emerald-50 text-emerald-700 px-2 py-1 rounded-md text-xs font-medium">
                              ✓ {formatCurrency(st.totalPaid || 0)}
                            </span>
                            {(st.outstanding || 0) > 0 && (
                              <span className="bg-amber-50 text-amber-700 px-2 py-1 rounded-md text-xs font-medium">
                                ⚠ {formatCurrency(st.outstanding)} due
                              </span>
                            )}
                          </div>
                          {p.notes && <p className="mt-2 text-xs text-gray-400 italic">📝 {p.notes}</p>}
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          <button onClick={() => handleCreateInvoice(p)}
                            className="bg-indigo-50 text-indigo-700 hover:bg-indigo-100 px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors">
                            <Banknote className="w-4 h-4" /> Invoice
                          </button>
                          <button onClick={() => { setTForm({ ...tForm, patientId: p.id }); setShowTForm(true); setActiveTab('treatments'); }}
                            className="bg-slate-50 text-slate-700 hover:bg-slate-100 px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors">
                            <Package className="w-4 h-4" /> Case
                          </button>
                          <button onClick={() => handleDeletePatient(p.id)}
                            className="p-2 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {filteredPatients.length === 0 && (
                  <div className="text-center py-16 bg-white rounded-xl border border-dashed border-gray-200">
                    <Users className="w-12 h-12 text-gray-200 mx-auto mb-3" />
                    <p className="text-gray-400 text-sm">No patients found.</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════════
            TAB 2 — TREATMENTS
        ══════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'treatments' && (
          <div className="space-y-6">
            <div className="flex justify-between items-center">
              <div>
                <h2 className="text-xl font-bold text-gray-900">Treatment Cases</h2>
                <p className="text-sm text-gray-500 mt-0.5">Track all lab cases and work orders</p>
              </div>
              <button onClick={() => setShowTForm(true)}
                className="bg-indigo-900 text-white px-4 py-2.5 rounded-lg font-medium text-sm flex items-center gap-2 hover:bg-indigo-800 transition-colors shadow-sm">
                <Plus className="w-4 h-4" /> New Case
              </button>
            </div>

            {/* New Case Form */}
            {showTForm && (
              <div className="bg-white rounded-xl border border-indigo-100 shadow-md p-6">
                <div className="flex justify-between items-center mb-5">
                  <h3 className="font-bold text-gray-800">New Treatment Case</h3>
                  <button onClick={() => setShowTForm(false)}>
                    <X className="w-5 h-5 text-gray-400 hover:text-gray-600" />
                  </button>
                </div>
                <form onSubmit={handleAddTreatment} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <Field label="Patient" isSelect required value={tForm.patientId}
                    onChange={(e) => setTForm({ ...tForm, patientId: e.target.value })}
                    options={[{ value: '', label: '-- Select Patient --' }, ...patients.map((p) => ({ value: p.id, label: p.patientName }))]} />
                  <Field label="Case Type" isSelect value={tForm.caseType}
                    onChange={(e) => {
                      const newType = e.target.value;
                      setTForm({ ...tForm, caseType: newType, restorationMode: getDefaultMode(newType) });
                    }}
                    options={TREATMENT_TYPES.map((t) => ({ value: t.code, label: `${t.code} – ${t.name}` }))} />
                  <Field label="Restoration Mode" isSelect value={tForm.restorationMode}
                    onChange={(e) => setTForm({ ...tForm, restorationMode: e.target.value })}
                    options={getFilteredModes(tForm.caseType).map((m) => ({ value: m.code, label: `${m.code} – ${m.name}` }))} />
                  <Field label="Tooth Numbers" value={tForm.toothNumbers}
                    onChange={(e) => setTForm({ ...tForm, toothNumbers: e.target.value })} placeholder="e.g. 11, 12, 21" />
                  <Field label="Shade" value={tForm.shade}
                    onChange={(e) => setTForm({ ...tForm, shade: e.target.value })} placeholder="e.g. A2, B1" />
                  <Field label="Material" value={tForm.material}
                    onChange={(e) => setTForm({ ...tForm, material: e.target.value })} placeholder="e.g. Zirconia, PFM" />
                  <Field label="Due Date" type="date" value={tForm.dueDate}
                    onChange={(e) => setTForm({ ...tForm, dueDate: e.target.value })} />
                  <Field label="Status" isSelect value={tForm.status}
                    onChange={(e) => setTForm({ ...tForm, status: e.target.value })}
                    options={CASE_STATUSES.map((s) => ({ value: s, label: s }))} />
                  <Field label="Notes" isTextarea value={tForm.notes}
                    onChange={(e) => setTForm({ ...tForm, notes: e.target.value })}
                    placeholder="Additional case details..." className="sm:col-span-2 lg:col-span-3" />
                  <div className="sm:col-span-2 lg:col-span-3 flex justify-end gap-3">
                    <button type="button" onClick={() => setShowTForm(false)}
                      className="px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-lg">Cancel</button>
                    <button type="submit" disabled={!tForm.patientId}
                      className="bg-indigo-900 text-white px-6 py-2 rounded-lg text-sm font-medium hover:bg-indigo-800 disabled:opacity-40">
                      Save Case
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* Status Filter Pills */}
            <div className="flex gap-2 flex-wrap">
              {['all', ...CASE_STATUSES].map((s) => {
                const count = s === 'all' ? treatments.length : treatments.filter((t) => t.status === s).length;
                return (
                  <button key={s} onClick={() => setTreatmentFilter(s)}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                      treatmentFilter === s
                        ? 'bg-indigo-900 text-white shadow-sm'
                        : 'bg-white text-gray-600 border border-gray-200 hover:border-indigo-300'
                    }`}>
                    {s === 'all' ? 'All Cases' : s}
                    <span className={`ml-1.5 px-1.5 py-0.5 rounded-full text-xs ${treatmentFilter === s ? 'bg-white/20' : 'bg-gray-100'}`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Treatment Cards */}
            <div className="grid gap-3">
              {filteredTreatments.map((t) => {
                const caseType = TREATMENT_TYPES.find((c) => c.code === t.caseType);
                const restMode = RESTORATION_MODES.find((m) => m.code === t.restorationMode);
                const isLastStatus = CASE_STATUSES.indexOf(t.status) >= CASE_STATUSES.length - 1;
                const isOverdue = t.dueDate && new Date(t.dueDate) < new Date() && t.status !== 'Completed' && t.status !== 'Shipped';
                return (
                  <div key={t.id} className="bg-white rounded-xl border border-gray-100 shadow-sm p-5">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-2 flex-wrap">
                          <span className="font-bold text-gray-900">{t.patientName}</span>
                          <StatusBadge status={t.status} />
                          {isOverdue && (
                            <span className="text-xs text-red-600 bg-red-50 px-2 py-0.5 rounded-full font-medium">
                              ⚠ Overdue
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-1.5 text-xs text-gray-500 mt-1">
                          <span><span className="font-semibold text-gray-700">Type:</span> {caseType?.name}</span>
                          <span><span className="font-semibold text-gray-700">Mode:</span> {restMode?.name}</span>
                          {t.toothNumbers && <span><span className="font-semibold text-gray-700">Teeth:</span> {t.toothNumbers}</span>}
                          {t.shade && <span><span className="font-semibold text-gray-700">Shade:</span> {t.shade}</span>}
                          {t.material && <span><span className="font-semibold text-gray-700">Material:</span> {t.material}</span>}
                          {t.dueDate && (
                            <span className={isOverdue ? 'text-red-600 font-semibold' : ''}>
                              <span className="font-semibold text-gray-700">Due:</span>{' '}
                              {new Date(t.dueDate).toLocaleDateString('en-MY', { day: '2-digit', month: 'short', year: 'numeric' })}
                            </span>
                          )}
                          <span><span className="font-semibold text-gray-700">Created:</span> {formatDate(t.createdAt)}</span>
                        </div>
                        {t.notes && <p className="mt-2 text-xs text-gray-400 italic">📝 {t.notes}</p>}
                      </div>
                      <div className="flex items-center gap-2">
                        {!isLastStatus && (
                          <button onClick={() => handleUpdateTreatmentStatus(t.id, t.status)}
                            className="text-xs bg-indigo-50 text-indigo-700 hover:bg-indigo-100 px-3 py-2 rounded-lg font-semibold flex items-center gap-1 transition-colors">
                            Advance <ChevronRight className="w-3 h-3" />
                          </button>
                        )}
                        <button onClick={() => handleDeleteTreatment(t.id)}
                          className="p-2 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
              {filteredTreatments.length === 0 && (
                <div className="text-center py-16 bg-white rounded-xl border border-dashed border-gray-200">
                  <Package className="w-12 h-12 text-gray-200 mx-auto mb-3" />
                  <p className="text-gray-400 text-sm">No treatment cases found.</p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════════
            TAB 3 — INVOICES (original, enhanced)
        ══════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'invoice' && (
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden min-h-[600px]">
            {selectedPatient ? (
              <div className="grid grid-cols-1 lg:grid-cols-4 h-full">
                {/* Sidebar History */}
                <div className="lg:col-span-1 bg-gray-50 border-r border-gray-100 p-4 flex flex-col">
                  <div className="flex justify-between items-center mb-4">
                    <div>
                      <h3 className="font-bold text-gray-700 text-sm flex items-center gap-1.5">
                        <Clock className="w-4 h-4" /> History
                      </h3>
                      <p className="text-xs text-gray-400 mt-0.5 font-medium truncate max-w-[130px]">
                        {selectedPatient.patientName}
                      </p>
                    </div>
                    <button onClick={handleNewInvoice}
                      className="text-xs bg-indigo-100 text-indigo-700 hover:bg-indigo-200 px-2 py-1 rounded font-medium flex items-center gap-1">
                      <FilePlus className="w-3 h-3" /> New
                    </button>
                  </div>
                  <div className="space-y-2 overflow-y-auto flex-1">
                    {patientInvoices.length > 0 ? (
                      patientInvoices.map((inv) => (
                        <div key={inv.id} onClick={() => handleLoadInvoice(inv)}
                          className={`group p-3 rounded-lg border cursor-pointer transition-all hover:shadow-sm ${
                            currentInvoiceId === inv.id
                              ? 'bg-white border-indigo-400 ring-1 ring-indigo-400'
                              : 'bg-white border-gray-200 hover:border-indigo-300'
                          }`}>
                          <div className="flex justify-between items-start">
                            <span className="text-xs font-mono font-bold text-gray-600 leading-tight">
                              {formatInvoiceNumber(inv.typeCode, inv.modeCode, selectedPatient.patientId, inv.invoiceVersion || 1)}
                            </span>
                            <button onClick={(e) => handleDeleteInvoice(e, inv.id)}
                              className="text-gray-200 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity">
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                          <div className="flex justify-between items-center mt-2">
                            <StatusBadge status={getInvoiceStatus(inv)} />
                            <span className="text-sm font-bold text-indigo-700">{formatCurrency(inv.totalAmount)}</span>
                          </div>
                          <div className="text-xs text-gray-400 mt-1">{formatDate(inv.createdAt)}</div>
                        </div>
                      ))
                    ) : (
                      <div className="text-center py-8 text-gray-400 text-xs italic border-2 border-dashed border-gray-200 rounded-lg">
                        No saved invoices
                      </div>
                    )}
                  </div>
                </div>

                {/* Invoice Form */}
                <div className="lg:col-span-3 flex flex-col">
                  <div className="p-6 border-b border-gray-100">
                    <div className="flex justify-between items-start mb-5">
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <h2 className="text-xl font-bold text-gray-900">Invoice Configuration</h2>
                          {currentInvoiceId
                            ? <span className="bg-amber-100 text-amber-700 text-xs px-2 py-0.5 rounded-full font-medium">Editing Saved</span>
                            : <span className="bg-emerald-100 text-emerald-700 text-xs px-2 py-0.5 rounded-full font-medium">New Invoice</span>
                          }
                        </div>
                        <p className="text-sm text-gray-500">
                          Patient: <span className="font-semibold text-indigo-700">{selectedPatient.patientName}</span>
                        </p>
                      </div>
                      <div className="bg-indigo-900 text-white px-4 py-2 rounded-lg shadow-sm text-right">
                        <span className="text-xs opacity-70 uppercase tracking-wider block">Invoice ID</span>
                        <span className="text-xl font-mono font-bold">{invoiceNumber}</span>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                        <label className="text-xs font-bold text-gray-500 uppercase mb-1.5 block">1. Treatment Type</label>
                        <select value={selectedTypeCode}
                          onChange={(e) => {
                            const newType = e.target.value;
                            setSelectedTypeCode(newType);
                            setSelectedModeCode(getDefaultMode(newType));
                          }}
                          className="w-full p-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-400 outline-none bg-white">
                          {TREATMENT_TYPES.map((t) => <option key={t.code} value={t.code}>{t.code} – {t.name}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="text-xs font-bold text-gray-500 uppercase mb-1.5 block">
                          2. Restoration Mode
                          <span className="ml-1 font-normal normal-case text-indigo-400">
                            ({getFilteredModes(selectedTypeCode).length} options)
                          </span>
                        </label>
                        <select value={selectedModeCode} onChange={(e) => setSelectedModeCode(e.target.value)}
                          className="w-full p-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-400 outline-none bg-white">
                          {getFilteredModes(selectedTypeCode).map((m) => <option key={m.code} value={m.code}>{m.code} – {m.name}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="text-xs font-bold text-gray-500 uppercase mb-1.5 block">3. Patient ID (Auto)</label>
                        <input disabled value={selectedPatient.patientId.slice(-4)}
                          className="w-full p-2.5 bg-gray-50 border border-gray-100 rounded-lg text-sm text-gray-400 cursor-not-allowed" />
                      </div>
                    </div>
                  </div>

                  <div className="p-6 flex-1">
                    <h3 className="font-bold text-gray-700 mb-4">Billable Items</h3>
                    <div className="space-y-2 mb-4">
                      {invoiceItems.map((item, idx) => (
                        <div key={idx} className="flex flex-col sm:flex-row gap-2 items-start sm:items-center bg-gray-50 p-3 rounded-lg">
                          <input placeholder="Description" value={item.description}
                            onChange={(e) => handleInvoiceItemChange(idx, 'description', e.target.value)}
                            className="flex-1 w-full p-2 border border-gray-200 rounded-lg text-sm outline-none focus:border-indigo-400 bg-white" />
                          <div className="relative w-full sm:w-28">
                            <span className="absolute left-2.5 top-2 text-gray-400 text-sm">RM</span>
                            <input type="number" placeholder="0.00" value={item.unitPrice}
                              onChange={(e) => handleInvoiceItemChange(idx, 'unitPrice', e.target.value)}
                              className="w-full p-2 pl-9 border border-gray-200 rounded-lg text-sm text-right outline-none focus:border-indigo-400 bg-white" />
                          </div>
                          <input type="number" placeholder="Qty" value={item.qty}
                            onChange={(e) => handleInvoiceItemChange(idx, 'qty', e.target.value)}
                            className="w-full sm:w-16 p-2 border border-gray-200 rounded-lg text-sm text-center outline-none focus:border-indigo-400 bg-white" />
                          <button onClick={() => invoiceItems.length > 1 && setInvoiceItems(invoiceItems.filter((_, i) => i !== idx))}
                            disabled={invoiceItems.length === 1}
                            className="p-1.5 text-gray-300 hover:text-red-500 disabled:opacity-20">
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                    <button onClick={() => setInvoiceItems([...invoiceItems, { description: '', unitPrice: 0, qty: 1 }])}
                      className="text-indigo-600 text-sm font-semibold hover:text-indigo-800 flex items-center gap-1">
                      <Plus className="w-4 h-4" /> Add Item
                    </button>
                  </div>

                  <div className="bg-gray-50 p-6 border-t border-gray-100">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div>
                        <label className="text-xs font-bold text-gray-500 uppercase mb-1.5 block">Invoice Remarks</label>
                        <textarea value={invoiceRemarks} onChange={(e) => setInvoiceRemarks(e.target.value)} rows={4}
                          className="w-full p-2.5 border border-gray-200 rounded-lg text-sm resize-none focus:ring-2 focus:ring-indigo-400 outline-none bg-white" />
                      </div>
                      <div className="flex flex-col justify-between">
                        <div className="bg-white rounded-lg p-4 border border-gray-100 mb-4">
                          <div className="flex justify-between text-sm text-gray-600 mb-2">
                            <span>Subtotal</span><span>{formatCurrency(invoiceTotal)}</span>
                          </div>
                          <div className="flex justify-between text-xl font-bold text-indigo-900 border-t border-gray-100 pt-2">
                            <span>Total Due</span><span>{formatCurrency(invoiceTotal)}</span>
                          </div>
                        </div>
                        <div className="flex gap-3">
                          <button onClick={handleSaveInvoice} disabled={invoiceTotal <= 0}
                            className="flex-1 bg-white border-2 border-indigo-900 text-indigo-900 py-3 rounded-xl font-bold shadow-sm hover:bg-indigo-50 transition-all flex items-center justify-center gap-2 disabled:opacity-40">
                            <Save className="w-5 h-5" /> Save
                          </button>
                          <button onClick={handlePrint} disabled={invoiceTotal <= 0}
                            className="flex-[2] bg-indigo-900 text-white py-3 rounded-xl font-bold shadow-lg hover:bg-indigo-800 transition-all flex items-center justify-center gap-2 disabled:opacity-40">
                            <Printer className="w-5 h-5" /> Print / PDF
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center h-96 text-center px-4">
                <div className="bg-gray-100 p-5 rounded-full mb-4">
                  <FileText className="w-8 h-8 text-gray-400" />
                </div>
                <h3 className="text-lg font-bold text-gray-700">No Patient Selected</h3>
                <p className="text-gray-400 text-sm mt-2 mb-6">
                  Go to the Patients tab and click "Invoice" on a patient to get started.
                </p>
                <button onClick={() => setActiveTab('patients')}
                  className="bg-indigo-900 text-white px-6 py-2.5 rounded-lg font-medium hover:bg-indigo-800 transition-colors">
                  Select Patient
                </button>
              </div>
            )}
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════════
            TAB 4 — PAYMENTS
        ══════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'payments' && (
          <div className="space-y-6">
            <div className="flex justify-between items-center">
              <div>
                <h2 className="text-xl font-bold text-gray-900">Payment Tracking</h2>
                <p className="text-sm text-gray-500 mt-0.5">Record payments and track outstanding balances</p>
              </div>
              <button onClick={() => setShowPayForm(true)}
                className="bg-indigo-900 text-white px-4 py-2.5 rounded-lg font-medium text-sm flex items-center gap-2 hover:bg-indigo-800 transition-colors shadow-sm">
                <Plus className="w-4 h-4" /> Record Payment
              </button>
            </div>

            {/* Summary Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard icon={Receipt} label="Total Billed" value={formatCurrency(reportData.totalRevenue)} color="indigo" />
              <StatCard icon={CheckCircle} label="Total Collected" value={formatCurrency(reportData.totalCollected)} color="green" />
              <StatCard icon={AlertCircle} label="Outstanding" value={formatCurrency(reportData.outstanding)} color="amber" />
              <StatCard icon={FileText} label="Invoice Status"
                value={`${invoices.filter((i) => getInvoiceStatus(i) === 'Paid').length} / ${invoices.length}`}
                sub="Invoices fully paid" color="blue" />
            </div>

            {/* Record Payment Form */}
            {showPayForm && (
              <div className="bg-white rounded-xl border border-indigo-100 shadow-md p-6">
                <div className="flex justify-between items-center mb-5">
                  <h3 className="font-bold text-gray-800">Record Payment</h3>
                  <button onClick={() => setShowPayForm(false)}>
                    <X className="w-5 h-5 text-gray-400 hover:text-gray-600" />
                  </button>
                </div>
                <form onSubmit={handleAddPayment} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div className="flex flex-col gap-1 sm:col-span-2">
                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wide">
                      Invoice <span className="text-red-400">*</span>
                    </label>
                    <select value={payForm.invoiceId} onChange={(e) => setPayForm({ ...payForm, invoiceId: e.target.value })} required
                      className="p-2.5 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-white">
                      <option value="">-- Select Invoice --</option>
                      {invoices
                        .filter((i) => getInvoiceStatus(i) !== 'Paid')
                        .map((inv) => {
                          const bal = (inv.totalAmount || 0) - (paymentsByInvoice[inv.id] || 0);
                          return (
                            <option key={inv.id} value={inv.id}>
                              {inv.invoiceNumber || inv.id} — {inv.patientName} — Balance: {formatCurrency(bal)}
                            </option>
                          );
                        })}
                    </select>
                  </div>
                  <Field label="Amount Paid (RM)" type="number" required value={payForm.amountPaid}
                    onChange={(e) => setPayForm({ ...payForm, amountPaid: e.target.value })} placeholder="0.00" />
                  <Field label="Payment Date" type="date" required value={payForm.paymentDate}
                    onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })} />
                  <Field label="Payment Method" isSelect value={payForm.paymentMethod}
                    onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })}
                    options={PAYMENT_METHODS.map((m) => ({ value: m, label: m }))} />
                  <Field label="Reference / Notes" value={payForm.notes}
                    onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })} placeholder="e.g. TXN123456" />
                  <div className="sm:col-span-2 lg:col-span-3 flex justify-end gap-3">
                    <button type="button" onClick={() => setShowPayForm(false)}
                      className="px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-lg">Cancel</button>
                    <button type="submit" disabled={!payForm.invoiceId || !payForm.amountPaid}
                      className="bg-indigo-900 text-white px-6 py-2 rounded-lg text-sm font-medium hover:bg-indigo-800 disabled:opacity-40">
                      Save Payment
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* Outstanding Invoices */}
            <div>
              <h3 className="font-bold text-gray-700 mb-3 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-500" /> Outstanding Invoices
              </h3>
              <div className="space-y-3">
                {invoices.filter((i) => getInvoiceStatus(i) !== 'Paid').map((inv) => {
                  const paid = paymentsByInvoice[inv.id] || 0;
                  const bal = (inv.totalAmount || 0) - paid;
                  const pct = inv.totalAmount > 0 ? (paid / inv.totalAmount) * 100 : 0;
                  return (
                    <div key={inv.id} className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex-1">
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            <span className="font-mono font-bold text-sm text-gray-700">{inv.invoiceNumber || inv.id}</span>
                            <StatusBadge status={getInvoiceStatus(inv)} />
                          </div>
                          <p className="text-sm text-gray-600 mb-2">{inv.patientName} · {formatDate(inv.createdAt)}</p>
                          <div className="flex items-center gap-3">
                            <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
                              <div className="h-full bg-emerald-500 rounded-full transition-all duration-500" style={{ width: `${pct}%` }} />
                            </div>
                            <span className="text-xs text-gray-500 w-10">{Math.round(pct)}%</span>
                          </div>
                        </div>
                        <div className="text-right flex-shrink-0">
                          <div className="text-xs text-gray-400">Billed: {formatCurrency(inv.totalAmount)}</div>
                          <div className="text-xs text-emerald-600">Paid: {formatCurrency(paid)}</div>
                          <div className="text-lg font-bold text-red-600">Balance: {formatCurrency(bal)}</div>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {invoices.filter((i) => getInvoiceStatus(i) !== 'Paid').length === 0 && (
                  <div className="text-center py-12 bg-white rounded-xl border border-dashed border-gray-200">
                    <CheckCircle className="w-10 h-10 text-emerald-300 mx-auto mb-2" />
                    <p className="text-gray-400 text-sm font-medium">All invoices are fully paid! 🎉</p>
                  </div>
                )}
              </div>
            </div>

            {/* Payment History Table */}
            <div>
              <h3 className="font-bold text-gray-700 mb-3 flex items-center gap-2">
                <Clock className="w-4 h-4" /> Payment History
              </h3>
              <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
                {payments.length > 0 ? (
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 border-b border-gray-100">
                      <tr>
                        <th className="text-left px-4 py-3 text-xs font-bold text-gray-500 uppercase">Date</th>
                        <th className="text-left px-4 py-3 text-xs font-bold text-gray-500 uppercase">Patient</th>
                        <th className="text-left px-4 py-3 text-xs font-bold text-gray-500 uppercase hidden sm:table-cell">Invoice</th>
                        <th className="text-left px-4 py-3 text-xs font-bold text-gray-500 uppercase hidden md:table-cell">Method</th>
                        <th className="text-right px-4 py-3 text-xs font-bold text-gray-500 uppercase">Amount</th>
                        <th className="px-4 py-3"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {payments.map((p) => (
                        <tr key={p.id} className="hover:bg-gray-50/50 transition-colors">
                          <td className="px-4 py-3 text-gray-600">{p.paymentDate}</td>
                          <td className="px-4 py-3 font-medium text-gray-800">{p.patientName}</td>
                          <td className="px-4 py-3 font-mono text-xs text-gray-500 hidden sm:table-cell">
                            {p.invoiceNumber || p.invoiceId?.slice(-8)}
                          </td>
                          <td className="px-4 py-3 hidden md:table-cell">
                            <span className="bg-slate-100 text-slate-600 text-xs px-2 py-0.5 rounded-full">{p.paymentMethod}</span>
                          </td>
                          <td className="px-4 py-3 text-right font-bold text-emerald-700">{formatCurrency(p.amountPaid)}</td>
                          <td className="px-4 py-3 text-right">
                            <button onClick={() => handleDeletePayment(p.id)} className="text-gray-300 hover:text-red-500 transition-colors">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-gray-50 border-t-2 border-gray-200">
                      <tr>
                        <td colSpan={4} className="px-4 py-3 text-sm font-bold text-gray-700">Total Collected</td>
                        <td className="px-4 py-3 text-right font-bold text-emerald-700 text-base">{formatCurrency(reportData.totalCollected)}</td>
                        <td></td>
                      </tr>
                    </tfoot>
                  </table>
                ) : (
                  <div className="text-center py-12">
                    <CreditCard className="w-10 h-10 text-gray-200 mx-auto mb-2" />
                    <p className="text-gray-400 text-sm">No payments recorded yet.</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════════
            TAB 5 — REPORTS
        ══════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'reports' && (
          <div className="space-y-8">
            <div>
              <h2 className="text-xl font-bold text-gray-900">Reports & Analytics</h2>
              <p className="text-sm text-gray-500 mt-0.5">Business performance overview for Dentopiece Lab Solution</p>
            </div>

            {/* KPI Summary Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
              <StatCard icon={TrendingUp} label="Total Revenue" value={formatCurrency(reportData.totalRevenue)} sub="All invoices" color="indigo" />
              <StatCard icon={CheckCircle} label="Collected" value={formatCurrency(reportData.totalCollected)} sub="Total payments in" color="green" />
              <StatCard icon={AlertCircle} label="Outstanding" value={formatCurrency(reportData.outstanding)} sub="Pending collection" color="amber" />
              <StatCard icon={Users} label="Active Clients" value={reportData.activePatients} sub={`of ${patients.length} total`} color="blue" />
              <StatCard icon={Package} label="Active Cases" value={reportData.activeCases} sub="In progress" color="slate" />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Monthly Revenue Chart */}
              <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6">
                <h3 className="font-bold text-gray-700 mb-5 flex items-center gap-2">
                  <BarChart2 className="w-5 h-5 text-indigo-600" /> Monthly Revenue (Last 6 Months)
                </h3>
                {reportData.monthly.length > 0 ? (
                  <div className="space-y-4">
                    {reportData.monthly.map((m, i) => {
                      const maxRev = Math.max(...reportData.monthly.map((x) => x.revenue), 1);
                      const pct = (m.revenue / maxRev) * 100;
                      return (
                        <div key={i}>
                          <div className="flex justify-between text-sm mb-1.5">
                            <span className="font-semibold text-gray-700">{m.label}</span>
                            <span className="font-bold text-indigo-700">{formatCurrency(m.revenue)}</span>
                          </div>
                          <div className="h-2.5 bg-gray-100 rounded-full overflow-hidden">
                            <div className="h-full bg-gradient-to-r from-indigo-700 to-indigo-500 rounded-full transition-all duration-700"
                              style={{ width: `${pct}%` }} />
                          </div>
                          <div className="text-xs text-gray-400 mt-1">{m.count} invoice{m.count !== 1 ? 's' : ''}</div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-gray-400 text-sm text-center py-8">No invoice data yet.</p>
                )}
              </div>

              {/* Top Patients by Revenue */}
              <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6">
                <h3 className="font-bold text-gray-700 mb-5 flex items-center gap-2">
                  <Users className="w-5 h-5 text-indigo-600" /> Top Patients by Revenue
                </h3>
                {reportData.topPatients.length > 0 ? (
                  <div className="space-y-4">
                    {reportData.topPatients.map((p, i) => {
                      const maxRev = Math.max(...reportData.topPatients.map((x) => x.totalBilled || 0), 1);
                      const pct = ((p.totalBilled || 0) / maxRev) * 100;
                      return (
                        <div key={p.id}>
                          <div className="flex justify-between text-sm mb-1.5">
                            <span className="font-semibold text-gray-700 flex items-center gap-2">
                              <span className="text-xs text-gray-400 font-mono w-4">#{i + 1}</span>
                              {p.patientName}
                            </span>
                            <span className="font-bold text-gray-800">{formatCurrency(p.totalBilled || 0)}</span>
                          </div>
                          <div className="h-2.5 bg-gray-100 rounded-full overflow-hidden">
                            <div className="h-full bg-gradient-to-r from-emerald-500 to-emerald-400 rounded-full"
                              style={{ width: `${pct}%` }} />
                          </div>
                          <div className="text-xs text-gray-400 mt-1">
                            {p.invoiceCount} invoice{p.invoiceCount !== 1 ? 's' : ''}
                            {(p.outstanding || 0) > 0 && (
                              <span className="text-amber-600 ml-2">· {formatCurrency(p.outstanding)} outstanding</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-gray-400 text-sm text-center py-8">No patient revenue data yet.</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Patient Status Breakdown */}
              <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6">
                <h3 className="font-bold text-gray-700 mb-5 flex items-center gap-2">
                  <PieChart className="w-5 h-5 text-indigo-600" /> Patient Status Breakdown
                </h3>
                <div className="grid grid-cols-3 gap-3 mb-4">
                  {['Active', 'Pending', 'Completed'].map((s) => {
                    const count = patients.filter((p) => p.status === s).length;
                    const pct = patients.length > 0 ? Math.round((count / patients.length) * 100) : 0;
                    return (
                      <div key={s} className="text-center p-4 rounded-xl bg-gray-50 border border-gray-100">
                        <StatusBadge status={s} />
                        <div className="text-3xl font-bold text-gray-900 mt-2">{count}</div>
                        <div className="text-xs text-gray-400">{pct}%</div>
                      </div>
                    );
                  })}
                </div>
                {patients.length > 0 && (
                  <div className="flex h-3 rounded-full overflow-hidden gap-0.5">
                    {['Active', 'Pending', 'Completed'].map((s, i) => {
                      const count = patients.filter((p) => p.status === s).length;
                      const pct = (count / patients.length) * 100;
                      const cols = ['bg-emerald-500', 'bg-amber-400', 'bg-slate-400'];
                      return pct > 0
                        ? <div key={s} className={`${cols[i]} transition-all`} style={{ width: `${pct}%` }} title={`${s}: ${count}`} />
                        : null;
                    })}
                  </div>
                )}
              </div>

              {/* Case Pipeline Status */}
              <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6">
                <h3 className="font-bold text-gray-700 mb-5 flex items-center gap-2">
                  <Activity className="w-5 h-5 text-indigo-600" /> Case Pipeline Status
                </h3>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                  {CASE_STATUSES.map((s, i) => {
                    const count = treatments.filter((t) => t.status === s).length;
                    const colorSets = [
                      'bg-sky-50 text-sky-700 border-sky-100',
                      'bg-indigo-50 text-indigo-700 border-indigo-100',
                      'bg-violet-50 text-violet-700 border-violet-100',
                      'bg-orange-50 text-orange-700 border-orange-100',
                      'bg-emerald-50 text-emerald-700 border-emerald-100',
                    ];
                    return (
                      <div key={s} className={`p-3 rounded-xl border text-center ${colorSets[i]}`}>
                        <div className="text-2xl font-bold">{count}</div>
                        <div className="text-xs font-semibold mt-1 leading-tight">{s}</div>
                      </div>
                    );
                  })}
                </div>
                {treatments.length > 0 && (
                  <div className="mt-4 space-y-1.5">
                    {CASE_STATUSES.map((s) => {
                      const count = treatments.filter((t) => t.status === s).length;
                      const pct = treatments.length > 0 ? (count / treatments.length) * 100 : 0;
                      const barCols = ['bg-sky-400', 'bg-indigo-500', 'bg-violet-500', 'bg-orange-400', 'bg-emerald-500'];
                      return (
                        <div key={s} className="flex items-center gap-2">
                          <span className="text-xs text-gray-500 w-24 truncate">{s}</span>
                          <div className="flex-1 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                            <div className={`h-full ${barCols[CASE_STATUSES.indexOf(s)]} rounded-full`} style={{ width: `${pct}%` }} />
                          </div>
                          <span className="text-xs text-gray-500 w-6 text-right">{count}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
