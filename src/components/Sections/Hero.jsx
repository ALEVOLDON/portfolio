import React, { Suspense, lazy } from 'react';
import Icon from '../UI/Icon';
import AvatarStatic from '../Three/AvatarStatic';
import { translations } from '../../data/translations';

const InteractiveAvatar = lazy(() => import('../Three/InteractiveAvatar'));
const VideoAvatar = lazy(() => import('../Three/VideoAvatar'));

const Hero = ({
    theme = 'cyber',
    profile,
    loading,
    scrollTo,
    language = 'en',
    avatarMode = 'video'
}) => {
    const t = translations[language].hero;

    return (
        <section id="home" className="min-h-screen md:h-screen flex items-center justify-center px-6 pt-20 relative overflow-hidden">
            {/* Slight lift so hero sits a bit higher than pure vertical center */}
            <div className="max-w-4xl w-full text-center z-10 -translate-y-6 md:-translate-y-10">
                {loading ? (
                    <div className="flex justify-center"><div className="animate-spin text-cyber-cyan"><Icon name="loader-2" size={48} /></div></div>
                ) : (
                    <div className="reveal reveal-scale">
                        <div className="animate-float">
                            <Suspense fallback={<AvatarStatic />}>
                                {avatarMode === 'video' ? (
                                    <VideoAvatar theme={theme} profile={profile} language={language} />
                                ) : (
                                    <InteractiveAvatar key={theme} theme={theme} profile={profile} loading={loading} language={language} />
                                )}
                            </Suspense>

                            <h1 className="font-hero mb-5 leading-[1.05]">
                                <span className="hero-title-shimmer block text-4xl md:text-6xl font-semibold tracking-[-0.03em]">
                                    {t.title}
                                </span>
                                <span className="block mt-3 text-lg md:text-2xl font-medium tracking-[-0.01em] text-white/90">
                                    {t.subtitle}
                                </span>
                            </h1>
                            <p className="font-hero text-base md:text-lg text-zinc-400 mb-10 max-w-xl mx-auto leading-relaxed font-normal tracking-[-0.01em] text-balance">
                                {t.description}
                            </p>
                            <div className="flex flex-col sm:flex-row items-center gap-3.5 justify-center">
                                <button
                                    onClick={() => scrollTo('projects')}
                                    className="px-7 py-3.5 rounded-full flex items-center justify-center gap-2 font-display font-semibold tracking-wider uppercase text-xs md:text-sm cursor-pointer bg-gradient-to-r from-[rgba(var(--primary-color-rgb),0.28)] to-[rgba(var(--secondary-color-rgb),0.28)] border border-[rgba(var(--primary-color-rgb),0.6)] text-white shadow-[0_0_24px_rgba(var(--primary-color-rgb),0.25),inset_0_1px_0_rgba(255,255,255,0.25)] hover:shadow-[0_0_32px_rgba(var(--primary-color-rgb),0.45)] hover:border-[rgba(var(--primary-color-rgb),0.9)] hover:-translate-y-0.5 transition-all duration-300 backdrop-blur-md"
                                >
                                    <Icon name="terminal" size={16} /> {t.viewProjects}
                                </button>
                                <button
                                    onClick={() => scrollTo('contact')}
                                    className="btn-glass btn-glass-primary px-6 py-3 flex items-center justify-center gap-2 font-display tracking-wider uppercase text-xs md:text-sm cursor-pointer"
                                >
                                    <Icon name="mail" size={16} /> {t.connect}
                                </button>
                                <button
                                    onClick={() => scrollTo('about')}
                                    className="px-5 py-3 rounded-full flex items-center justify-center gap-2 font-display tracking-wider uppercase text-xs md:text-sm cursor-pointer border border-white/10 bg-white/[0.03] text-zinc-300 hover:text-white hover:border-white/25 hover:bg-white/[0.06] transition-all duration-300"
                                >
                                    <Icon name="sliders" size={15} /> {t.workWithMe}
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
            
            {/* Scroll Down Indicator */}
            <div className="absolute bottom-24 left-0 right-0 mx-auto w-fit hidden md:flex flex-col items-center gap-2 text-gray-500 font-mono text-[10px] uppercase tracking-widest pointer-events-none opacity-60 hover:opacity-100 transition-opacity duration-300">
                <span>{t.scrollDown}</span>
                <div className="w-5 h-8 border-2 border-gray-500 rounded-full flex justify-center p-1">
                    <div className="w-1.5 h-1.5 bg-cyber-cyan rounded-full animate-bounce"></div>
                </div>
            </div>
        </section>
    );
};

export default Hero;
