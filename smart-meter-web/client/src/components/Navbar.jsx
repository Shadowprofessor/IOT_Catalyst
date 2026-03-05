
import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Activity, LayoutGrid, Github } from 'lucide-react';

const Navbar = () => {
    const navigate = useNavigate();
    const location = useLocation();

    return (
        <nav className="fixed top-0 left-0 right-0 z-50 border-b border-white/5 bg-background/60 backdrop-blur-md">
            <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
                {/* Logo */}
                <div
                    onClick={() => navigate('/')}
                    className="flex items-center space-x-3 cursor-pointer group"
                >
                    <div className="p-2 bg-primary/10 rounded-lg group-hover:bg-primary/20 transition-colors">
                        <Activity className="text-primary w-6 h-6" />
                    </div>
                    <span className="text-lg font-bold tracking-tight">
                        Smart<span className="text-primary">Meter</span>
                    </span>
                </div>

                {/* Navigation */}
                <div className="flex items-center space-x-6 overflow-x-auto no-scrollbar mask-fade-right px-4 max-w-[50vw] md:max-w-none">
                    <button
                        onClick={() => navigate('/')}
                        className={`text-sm font-semibold whitespace-nowrap transition-all ${location.pathname === '/' ? 'text-primary' : 'text-gray-400 hover:text-white'}`}
                    >
                        Overview
                    </button>
                    <button className="text-sm font-semibold whitespace-nowrap text-gray-400 hover:text-white transition-all">
                        Documentation
                    </button>
                    <button className="text-sm font-semibold whitespace-nowrap text-gray-400 hover:text-white transition-all">
                        Support
                    </button>
                    <button className="text-sm font-semibold whitespace-nowrap text-gray-400 hover:text-white transition-all">
                        API Status
                    </button>
                    <button className="text-sm font-semibold whitespace-nowrap text-gray-400 hover:text-white transition-all">
                        Community
                    </button>
                </div>

                {/* Actions */}
                <div className="flex items-center space-x-4">
                    <a
                        href="https://github.com"
                        target="_blank"
                        rel="noreferrer"
                        className="text-gray-400 hover:text-white transition-colors"
                    >
                        <Github size={20} />
                    </a>
                    <button className="btn-primary py-2 px-4 text-sm">
                        Get Started
                    </button>
                </div>
            </div>
        </nav>
    );
};

export default Navbar;
