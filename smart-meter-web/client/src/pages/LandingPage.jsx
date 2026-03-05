import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Factory, Droplets, Zap, Activity, ArrowRight } from 'lucide-react';
import Navbar from '../components/Navbar';

const industries = [
    {
        id: 'agriculture',
        title: 'Agriculture',
        icon: <Droplets size={40} className="text-success" />,
        description: 'Monitor pH levels in soil and hydroponics.',
        deviceType: 'ph-meter-01',
        gradient: 'from-green-500/20 to-emerald-500/5'
    },
    {
        id: 'electronics',
        title: 'Electronics',
        icon: <Zap size={40} className="text-warning" />,
        description: 'Real-time voltage and current monitoring.',
        deviceType: 'multi-meter-01',
        gradient: 'from-amber-500/20 to-orange-500/5'
    },
    {
        id: 'water',
        title: 'Water Quality',
        icon: <Activity size={40} className="text-primary" />,
        description: 'Track TDS levels for safe consumption.',
        deviceType: 'tds-meter-01',
        gradient: 'from-blue-500/20 to-cyan-500/5',
        underConstruction: true
    },
    {
        id: 'industrial',
        title: 'Smart Utilities',
        icon: <Factory size={40} className="text-accent" />,
        description: 'Energy management and machine data.',
        deviceType: 'smart-meter-01',
        gradient: 'from-violet-500/20 to-purple-500/5',
        underConstruction: true
    }
];

const LandingPage = () => {
    const navigate = useNavigate();

    return (
        <div className="min-h-screen flex flex-col">
            <Navbar />

            <div className="flex-1 flex flex-col items-center justify-center p-6 pt-24 relative overflow-hidden">
                {/* Background Glows */}
                <div className="absolute top-20 left-1/4 w-96 h-96 bg-primary/20 rounded-full blur-[100px] -z-10 animate-pulse-glow"></div>
                <div className="absolute bottom-20 right-1/4 w-96 h-96 bg-accent/20 rounded-full blur-[100px] -z-10 animate-pulse-glow" style={{ animationDelay: '1s' }}></div>

                <div className="text-center mb-20 max-w-4xl mx-auto">
                    <div className="inline-block mb-4 px-4 py-1.5 rounded-full bg-white/5 border border-white/10 text-sm font-medium text-primary animate-float">
                        ✨ Next-Gen Device Monitoring
                    </div>
                    <h1 className="text-6xl md:text-7xl font-bold mb-6 tracking-tight leading-tight">
                        Transform Any Meter into a <br />
                        <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary via-accent to-primary bg-[length:200%_auto] animate-gradient">
                            Smart Device
                        </span>
                    </h1>
                    <p className="text-xl text-gray-400 max-w-2xl mx-auto leading-relaxed">
                        The complete platform for real-time OCR monitoring. Select your industry to instantly digitize your analog and digital meters.
                    </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 w-full max-w-7xl px-4">
                    {industries.map((industry) => (
                        <div
                            key={industry.id}
                            onClick={() => !industry.underConstruction && navigate(`/dashboard/${industry.deviceType}`)}
                            className={`group glass-card p-8 relative overflow-hidden ${industry.underConstruction ? 'cursor-not-allowed opacity-75' : 'cursor-pointer'}`}
                        >
                            <div className={`absolute inset-0 bg-gradient-to-br ${industry.gradient} opacity-0 ${!industry.underConstruction && 'group-hover:opacity-100'} transition-opacity duration-500`}></div>

                            <div className="relative z-10 flex flex-col h-full">
                                <div className="flex justify-between items-start mb-6">
                                    <div className="p-4 rounded-2xl bg-surface/50 w-fit group-hover:scale-110 transition-transform duration-300 border border-white/5">
                                        {industry.icon}
                                    </div>
                                    {industry.underConstruction && (
                                        <span className="text-[10px] font-bold uppercase tracking-widest px-2 py-1 bg-white/5 border border-white/10 rounded text-gray-400">
                                            Under Construction
                                        </span>
                                    )}
                                </div>

                                <h3 className="text-2xl font-bold mb-3 text-gray-100">{industry.title}</h3>
                                <p className="text-gray-400 mb-8 flex-1 leading-relaxed">
                                    {industry.description}
                                </p>

                                {!industry.underConstruction ? (
                                    <div className="flex items-center text-sm font-semibold text-primary group-hover:translate-x-2 transition-transform">
                                        Launch Dashboard <ArrowRight size={16} className="ml-2" />
                                    </div>
                                ) : (
                                    <div className="text-sm font-medium text-gray-500">
                                        Coming Soon...
                                    </div>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
};

export default LandingPage;
