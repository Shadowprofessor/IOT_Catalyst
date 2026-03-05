import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
    AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
    ReferenceLine
} from 'recharts';
import {
    Bell, Settings, ArrowLeft, Activity, AlertTriangle, CheckCircle,
    Camera, History, RefreshCw, Zap, Wifi, WifiOff, TrendingUp, TrendingDown
} from 'lucide-react';
import Webcam from 'react-webcam';
import Navbar from '../components/Navbar';

// ─── Helpers ────────────────────────────────────────────────────────────────
const isCameraAlive = (lastUpdated, windowSec = 15) =>
    lastUpdated && (Date.now() - new Date(lastUpdated).getTime()) / 1000 < windowSec;

const getStatusMeta = (status, alert) => {
    if (alert) return { color: 'text-danger', bg: 'bg-danger/10', border: 'border-danger/30', dot: 'bg-danger' };
    if (['Normal', 'Safe', 'Excellent', 'Neutral'].includes(status))
        return { color: 'text-success', bg: 'bg-success/10', border: 'border-success/30', dot: 'bg-success' };
    if (['Good', 'Acidic', 'Basic'].includes(status))
        return { color: 'text-warning', bg: 'bg-warning/10', border: 'border-warning/30', dot: 'bg-warning' };
    return { color: 'text-danger', bg: 'bg-danger/10', border: 'border-danger/30', dot: 'bg-danger' };
};

// ─── Custom Tooltip ──────────────────────────────────────────────────────────
const CustomTooltip = ({ active, payload, label, unit, min, max }) => {
    if (!active || !payload?.length) return null;
    const val = payload[0]?.value;
    const isAlert = val < min || val > max;
    return (
        <div className="bg-surface border border-white/10 rounded-xl p-3 shadow-2xl text-xs">
            <p className="text-gray-400 mb-1">{label}</p>
            <p className={`text-lg font-bold font-mono ${isAlert ? 'text-danger' : 'text-primary'}`}>
                {val} <span className="text-gray-500 text-xs font-normal">{unit}</span>
            </p>
            {isAlert && <p className="text-danger mt-1 flex items-center gap-1"><AlertTriangle size={10} /> Out of bounds</p>}
        </div>
    );
};

// ─── Main Component ──────────────────────────────────────────────────────────
const Dashboard = () => {
    const { deviceId } = useParams();
    const navigate = useNavigate();
    const webcamRef = useRef(null);

    const [device, setDevice] = useState(null);
    const [history, setHistory] = useState([]);
    const [logs, setLogs] = useState([]);
    const [config, setConfig] = useState({ min: 0, max: 100, email: '', phone: '' });
    const [alert, setAlert] = useState(null);
    const [isLive, setIsLive] = useState(false);
    const [autoRefresh, setAutoRefresh] = useState(false);
    const [capturing, setCapturing] = useState(false);
    const [configSaved, setConfigSaved] = useState(false);

    // ── Fetch latest data from backend ──────────────────────────────────────
    const fetchData = useCallback(async () => {
        try {
            const [devRes, histRes] = await Promise.all([
                fetch(`/api/devices/${deviceId}`),
                fetch(`/api/devices/${deviceId}/history`)
            ]);
            const devData = await devRes.json();
            const histData = await histRes.json();

            setDevice(devData);
            if (devData.config) setConfig(prev => ({ ...prev, ...devData.config }));
            setLogs(histData);

            const chartData = [...histData]
                .reverse()
                .slice(-40)
                .map(h => ({
                    time: new Date(h.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
                    value: parseFloat(Number(h.value).toFixed(3))
                }));
            setHistory(chartData);
        } catch (err) {
            console.error('fetchData error', err);
        }
    }, [deviceId]);

    // ── Initial load ─────────────────────────────────────────────────────────
    useEffect(() => {
        fetchData();
    }, [fetchData]);

    // ── Smart polling loop ───────────────────────────────────────────────────
    useEffect(() => {
        const interval = setInterval(async () => {
            if (isLive) {
                // Browser cam mode
                if (autoRefresh) captureAndAnalyze();
                else fetchData();
            } else {
                // Always fetch latest real data (from ESP32 or Cloud Watcher)
                fetchData();
            }
        }, 3000);

        return () => clearInterval(interval);
    }, [isLive, autoRefresh, deviceId, fetchData]);

    // ── Browser webcam capture + OCR ─────────────────────────────────────────
    const captureAndAnalyze = useCallback(async () => {
        if (!webcamRef.current || capturing) return;
        setCapturing(true);
        try {
            const imageSrc = webcamRef.current.getScreenshot();
            if (!imageSrc) return;
            const blob = await (await fetch(imageSrc)).blob();
            const formData = new FormData();
            formData.append('image', new File([blob], 'capture.jpg', { type: 'image/jpeg' }));
            formData.append('deviceId', deviceId);
            const res = await fetch('/api/upload-reading', { method: 'POST', body: formData });
            const result = await res.json();
            if (result.success) {
                setAlert(result.alert?.message || null);
                fetchData();
            }
        } catch (err) {
            console.error('OCR Failed', err);
        } finally {
            setCapturing(false);
        }
    }, [capturing, deviceId, fetchData]);

    // ── Save config ──────────────────────────────────────────────────────────
    const saveConfig = async () => {
        await fetch('/api/alerts/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ deviceId, ...config })
        });
        setConfigSaved(true);
        setTimeout(() => setConfigSaved(false), 2000);
    };

    // ── Derived state ────────────────────────────────────────────────────────
    const camActive = isCameraAlive(device?.lastUpdated);
    const statusMeta = device ? getStatusMeta(device.status, alert) : {};
    const trend = history.length >= 2
        ? history[history.length - 1].value - history[history.length - 2].value
        : 0;

    // ── Loading ──────────────────────────────────────────────────────────────
    if (!device) return (
        <div className="min-h-screen flex items-center justify-center bg-background">
            <div className="flex flex-col items-center gap-4">
                <div className="w-12 h-12 rounded-full border-2 border-t-primary border-primary/20 animate-spin" />
                <p className="text-gray-500 text-sm">Connecting to device…</p>
            </div>
        </div>
    );

    // ── Render ───────────────────────────────────────────────────────────────
    return (
        <div className="min-h-screen flex flex-col bg-background">
            <Navbar />

            <div className="flex-1 p-4 md:p-6 pt-24 max-w-7xl mx-auto w-full">

                {/* Header */}
                <div className="flex items-center justify-between mb-8 flex-wrap gap-4">
                    <div className="flex items-center space-x-4">
                        <button
                            onClick={() => navigate('/')}
                            className="p-2 rounded-lg bg-surface/50 hover:bg-surface border border-white/5 transition-colors"
                        >
                            <ArrowLeft size={20} className="text-gray-400" />
                        </button>
                        <div>
                            <h1 className="text-2xl md:text-3xl font-bold text-white">{device.name}</h1>
                            <div className="flex items-center gap-3 mt-1 flex-wrap">
                                <span className={`flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider ${camActive ? 'text-primary' : 'text-gray-500'}`}>
                                    {camActive ? <Wifi size={12} /> : <WifiOff size={12} />}
                                    {camActive ? 'ESP32-CAM Live' : isLive ? 'Browser Camera' : 'Simulation Mode'}
                                </span>
                                <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dot} ${alert ? 'animate-pulse' : ''}`} />
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-3">
                        <button
                            id="toggle-camera"
                            onClick={() => { setIsLive(v => !v); setAutoRefresh(false); }}
                            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all border ${isLive
                                ? 'bg-danger/10 text-danger border-danger/20 hover:bg-danger/20'
                                : 'bg-primary/10 text-primary border-primary/20 hover:bg-primary/20'}`}
                        >
                            <Camera size={14} className="inline mr-2" />
                            {isLive ? 'Stop Camera' : 'Start Camera'}
                        </button>
                    </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

                    {/* ── Left column ─────────────────────────────────────── */}
                    <div className="lg:col-span-2 space-y-6">

                        {/* Readout card */}
                        <div className="glass-panel p-0 overflow-hidden relative">
                            <div className="h-0.5 bg-gradient-to-r from-primary via-accent to-primary opacity-60" />
                            <div className="p-6 md:p-8 grid grid-cols-1 md:grid-cols-2 gap-8 items-center">

                                {/* Numeric readout */}
                                <div className="text-center md:text-left">
                                    <p className="text-xs text-gray-500 uppercase tracking-widest mb-3 font-medium">Current Reading</p>
                                    <div className="flex items-baseline justify-center md:justify-start gap-3">
                                        <span className={`text-7xl md:text-8xl font-mono font-bold tracking-tighter drop-shadow-2xl transition-colors duration-500 ${statusMeta.color}`}>
                                            {Number(device.value).toFixed(
                                                device.type === 'pH' ? 2 :
                                                    device.type === 'TDS' ? 0 : 2
                                            )}
                                        </span>
                                        <span className="text-2xl text-gray-500 font-medium">{device.unit}</span>
                                    </div>

                                    {/* Trend */}
                                    <div className="flex items-center gap-2 mt-3 justify-center md:justify-start">
                                        {trend > 0
                                            ? <TrendingUp size={14} className="text-warning" />
                                            : trend < 0
                                                ? <TrendingDown size={14} className="text-success" />
                                                : null}
                                        <span className="text-xs text-gray-500">
                                            {trend > 0 ? `+${trend.toFixed(2)}` : trend.toFixed(2)} from last
                                        </span>
                                    </div>

                                    {/* Status badge */}
                                    <div className={`mt-4 inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium border ${statusMeta.bg} ${statusMeta.color} ${statusMeta.border}`}>
                                        {alert ? <AlertTriangle size={14} /> : <CheckCircle size={14} />}
                                        {alert || device.status}
                                    </div>
                                </div>

                                {/* Camera / placeholder */}
                                <div className="relative aspect-video bg-black/40 rounded-xl overflow-hidden border border-white/10 shadow-inner">
                                    {isLive ? (
                                        <>
                                            <Webcam
                                                audio={false}
                                                ref={webcamRef}
                                                screenshotFormat="image/jpeg"
                                                className="w-full h-full object-cover"
                                            />
                                            <div className="absolute bottom-0 left-0 right-0 p-3 bg-gradient-to-t from-black/80 to-transparent flex justify-center gap-3">
                                                <button
                                                    id="capture-btn"
                                                    onClick={captureAndAnalyze}
                                                    disabled={capturing}
                                                    className="btn-primary py-1.5 px-4 text-xs flex items-center gap-2 disabled:opacity-60"
                                                >
                                                    {capturing
                                                        ? <RefreshCw size={12} className="animate-spin" />
                                                        : <Camera size={12} />}
                                                    {capturing ? 'Analyzing…' : 'Capture'}
                                                </button>
                                                <button
                                                    id="auto-btn"
                                                    onClick={() => setAutoRefresh(v => !v)}
                                                    className={`py-1.5 px-4 rounded-lg text-xs font-medium border flex items-center gap-2 transition-colors ${autoRefresh
                                                        ? 'bg-success/20 text-success border-success/30'
                                                        : 'bg-white/10 text-gray-300 border-white/10 hover:bg-white/20'}`}
                                                >
                                                    <RefreshCw size={12} className={autoRefresh ? 'animate-spin' : ''} />
                                                    {autoRefresh ? 'Auto ON' : 'Auto OFF'}
                                                </button>
                                            </div>
                                        </>
                                    ) : camActive ? (
                                        <div className="absolute inset-0 group">
                                            <img
                                                src={`/uploads/latest.jpg?t=${device.lastUpdated ? new Date(device.lastUpdated).getTime() : Date.now()}`}
                                                className="w-full h-full object-cover transition-transform group-hover:scale-105 duration-700"
                                                alt="Latest ESP32-CAM"
                                                onError={(e) => {
                                                    // Only show placeholder if the actual image fails to load
                                                    if (!e.target.src.includes('placeholder')) {
                                                        e.target.src = 'https://images.unsplash.com/photo-1558362302-36ef8a234396?auto=format&fit=crop&q=80&w=800';
                                                    }
                                                }}
                                            />
                                            <div className="absolute bottom-0 left-0 right-0 p-3 bg-gradient-to-t from-black/80 to-transparent">
                                                <div className="flex items-center justify-between">
                                                    <span className="text-[10px] text-primary font-bold flex items-center gap-1.5 uppercase tracking-tighter">
                                                        <Wifi size={10} className="animate-pulse" /> ESP32-CAM Capture
                                                    </span>
                                                    <span className="text-[10px] text-gray-400 font-mono">
                                                        {device.lastUpdated ? new Date(device.lastUpdated).toLocaleTimeString() : ''}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-gray-600">
                                            <Activity size={40} className="opacity-20" />
                                            <p className="text-sm font-medium">Simulation Active</p>
                                            <p className="text-xs text-gray-600 opacity-50">Connect ESP32-CAM or Start Camera</p>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Chart */}
                        <div className="glass-panel p-6">
                            <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
                                <div className="flex items-center gap-4">
                                    <h3 className="text-lg font-semibold text-white flex items-center gap-2">
                                        <Activity size={18} className="text-primary" /> Real-time Trend
                                    </h3>
                                    {camActive && (
                                        <span className="flex items-center gap-1 bg-primary/10 border border-primary/20 px-2 py-0.5 rounded-full text-[10px] font-bold text-primary animate-pulse">
                                            <Zap size={9} /> CAMERA LINKED
                                        </span>
                                    )}
                                </div>
                                <span className="text-xs text-gray-500">{history.length} data points</span>
                            </div>

                            {history.length === 0 ? (
                                <div className="h-[280px] flex items-center justify-center text-gray-600 text-sm">
                                    Waiting for data…
                                </div>
                            ) : (
                                <div className="h-[280px]">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <AreaChart data={history} margin={{ top: 5, right: 5, left: -10, bottom: 0 }}>
                                            <defs>
                                                <linearGradient id="grad" x1="0" y1="0" x2="0" y2="1">
                                                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.35} />
                                                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                                                </linearGradient>
                                            </defs>
                                            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" vertical={false} />
                                            <XAxis dataKey="time" stroke="#475569" fontSize={10} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                                            <YAxis stroke="#475569" fontSize={10} tickLine={false} axisLine={false} domain={['auto', 'auto']} />
                                            <Tooltip content={<CustomTooltip unit={device.unit} min={config.min} max={config.max} />} />
                                            {config.min != null && <ReferenceLine y={config.min} stroke="#ef4444" strokeDasharray="4 4" strokeOpacity={0.5} label={{ value: 'Min', fill: '#ef4444', fontSize: 9 }} />}
                                            {config.max != null && <ReferenceLine y={config.max} stroke="#ef4444" strokeDasharray="4 4" strokeOpacity={0.5} label={{ value: 'Max', fill: '#ef4444', fontSize: 9 }} />}
                                            <Area type="monotone" dataKey="value" stroke="#3b82f6" strokeWidth={2} fill="url(#grad)" dot={false} activeDot={{ r: 5, fill: '#3b82f6' }} />
                                        </AreaChart>
                                    </ResponsiveContainer>
                                </div>
                            )}
                        </div>

                        {/* Activity log */}
                        <div className="glass-panel p-6">
                            <div className="flex items-center justify-between mb-5">
                                <h3 className="text-lg font-semibold text-white flex items-center gap-2">
                                    <History size={18} className="text-accent" /> Recent Activity
                                </h3>
                                <span className="text-xs text-gray-600">{logs.length} entries</span>
                            </div>
                            <div className="overflow-hidden rounded-xl border border-white/5">
                                <table className="w-full text-left">
                                    <thead className="bg-surface/60">
                                        <tr>
                                            {['Timestamp', 'Value', 'Status'].map(h => (
                                                <th key={h} className="py-3 px-4 text-[10px] font-semibold uppercase tracking-wider text-gray-500">{h}</th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-white/5">
                                        {logs.slice(0, 8).map(log => {
                                            const isOutOfBounds = log.value < config.min || log.value > config.max;
                                            return (
                                                <tr key={log.id} className="hover:bg-white/4 transition-colors">
                                                    <td className="py-3 px-4 text-xs text-gray-400 font-mono">
                                                        {new Date(log.timestamp).toLocaleTimeString()}
                                                    </td>
                                                    <td className="py-3 px-4 text-sm font-bold text-white font-mono">
                                                        {Number(log.value).toFixed(2)} <span className="text-gray-600 font-normal text-xs">{device.unit}</span>
                                                    </td>
                                                    <td className="py-3 px-4">
                                                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold ${isOutOfBounds ? 'bg-danger/10 text-danger' : 'bg-success/10 text-success'}`}>
                                                            {isOutOfBounds ? <AlertTriangle size={9} /> : <CheckCircle size={9} />}
                                                            {isOutOfBounds ? 'Alert' : 'Normal'}
                                                        </span>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                        {logs.length === 0 && (
                                            <tr>
                                                <td colSpan={3} className="py-8 text-center text-gray-600 text-sm">No readings yet</td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>

                    {/* ── Right column (Intelligence panel) ────────────────── */}
                    <div className="space-y-6">
                        <div className="glass-panel p-6 sticky top-24">
                            <div className="flex items-center gap-3 mb-6">
                                <div className="p-2 bg-accent/10 rounded-lg">
                                    <Settings size={18} className="text-accent" />
                                </div>
                                <h3 className="text-lg font-semibold text-white">Intelligence</h3>
                            </div>

                            {/* Device info */}
                            <div className="mb-6 p-3 rounded-xl bg-black/20 border border-white/5 text-xs space-y-2">
                                <div className="flex justify-between text-gray-500">
                                    <span>Device ID</span><span className="text-gray-300 font-mono">{device.id}</span>
                                </div>
                                <div className="flex justify-between text-gray-500">
                                    <span>Type</span><span className="text-gray-300">{device.type}</span>
                                </div>
                                <div className="flex justify-between text-gray-500">
                                    <span>Last Update</span>
                                    <span className="text-gray-300 font-mono">
                                        {device.lastUpdated ? new Date(device.lastUpdated).toLocaleTimeString() : '—'}
                                    </span>
                                </div>
                                <div className="flex justify-between text-gray-500">
                                    <span>Source</span>
                                    <span className={`font-semibold ${camActive ? 'text-primary' : 'text-gray-500'}`}>
                                        {camActive ? 'ESP32-CAM' : isLive ? 'Browser Cam' : 'Simulation'}
                                    </span>
                                </div>
                            </div>

                            {/* Thresholds */}
                            <div className="p-4 rounded-xl bg-surface/50 border border-white/5 mb-4">
                                <h4 className="text-[10px] font-bold text-gray-400 mb-4 uppercase tracking-wider">Alert Thresholds</h4>
                                <div className="space-y-3">
                                    {[
                                        { label: 'Min Value', key: 'min', type: 'number', placeholder: '0' },
                                        { label: 'Max Value', key: 'max', type: 'number', placeholder: '100' }
                                    ].map(f => (
                                        <div key={f.key}>
                                            <label className="block text-xs text-gray-500 mb-1.5">{f.label}</label>
                                            <input
                                                type={f.type}
                                                value={config[f.key] ?? ''}
                                                placeholder={f.placeholder}
                                                onChange={e => setConfig(c => ({ ...c, [f.key]: Number(e.target.value) }))}
                                                className="input-field"
                                                id={`input-${f.key}`}
                                            />
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Notifications */}
                            <div className="p-4 rounded-xl bg-surface/50 border border-white/5 mb-4">
                                <h4 className="text-[10px] font-bold text-gray-400 mb-4 uppercase tracking-wider">Notifications</h4>
                                <div className="space-y-3">
                                    {[
                                        { label: 'Email', key: 'email', type: 'email', placeholder: 'admin@company.com' },
                                        { label: 'SMS (Twilio)', key: 'phone', type: 'tel', placeholder: '+1234567890' }
                                    ].map(f => (
                                        <div key={f.key}>
                                            <label className="block text-xs text-gray-500 mb-1.5">{f.label}</label>
                                            <div className="relative">
                                                <Bell size={13} className="absolute left-3 top-3.5 text-gray-500" />
                                                <input
                                                    type={f.type}
                                                    value={config[f.key] ?? ''}
                                                    placeholder={f.placeholder}
                                                    onChange={e => setConfig(c => ({ ...c, [f.key]: e.target.value }))}
                                                    className="input-field pl-9"
                                                    id={`input-${f.key}`}
                                                />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            <button
                                id="save-config"
                                onClick={saveConfig}
                                className={`w-full btn-primary flex items-center justify-center gap-2 transition-all ${configSaved ? 'from-success to-success' : ''}`}
                            >
                                <CheckCircle size={16} />
                                {configSaved ? 'Saved!' : 'Save Configuration'}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default Dashboard;
