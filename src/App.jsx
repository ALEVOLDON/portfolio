import React, { Suspense, lazy, useState, useEffect, useCallback, useRef } from 'react';
import CustomCursor from './components/UI/CustomCursor';
import BackgroundControls from './components/UI/BackgroundControls';
import Navbar from './components/UI/Navbar';
import Hero from './components/Sections/Hero';
import WhatICreate from './components/Sections/WhatICreate';
import About from './components/Sections/About';
import Projects from './components/Sections/Projects';
import DeferredBrainGraph from './components/Sections/DeferredBrainGraph';
import Contact from './components/Sections/Contact';
import ScrollToTop from './components/UI/ScrollToTop';
import SpotifyPlayer from './components/UI/SpotifyPlayer';
import AudioService from './services/AudioService';
import ModularSynth from './components/Synth/ModularSynth';
import { translations } from './data/translations';
import { usePortfolioData } from './hooks/usePortfolioData';
import { trackEvent } from './services/analytics';

const PlasmaBackground = lazy(() => import('./components/Three/PlasmaBackground'));
const VideoBackground = lazy(() => import('./components/Three/VideoBackground'));

const StaticBackground = () => (
  <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden bg-cyber-black">
    <div className="background-vignette" />
  </div>
);

const BG_MODE_KEY = 'bgMode';
const AVATAR_MODE_KEY = 'heroAvatarMode';
const LANGUAGE_KEY = 'portfolioLanguage';

const themeOrder = ['solar', 'emerald', 'cyber', 'void'];

const getChronoTheme = (hour) => {
  if (hour >= 6 && hour < 12) return 'solar';     // Morning (6 AM - 12 PM)
  if (hour >= 12 && hour < 18) return 'emerald';  // Afternoon (12 PM - 6 PM)
  if (hour >= 18 && hour < 24) return 'cyber';    // Evening (6 PM - 12 AM)
  return 'void';                                  // Night (12 AM - 6 AM)
};

const readStorage = (key, fallback) => {
  try {
    const value = localStorage.getItem(key);
    return value !== null ? value : fallback;
  } catch {
    return fallback;
  }
};

const readNumberStorage = (key, fallback) => {
  const raw = readStorage(key, null);
  if (raw === null) return fallback;
  const parsed = parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const writeStorage = (key, value) => {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    /* ignore storage quota or privacy mode errors */
  }
};

const App = () => {
  const { profile, repos, stats, readme, loading } = usePortfolioData();
  const [activeSection, setActiveSection] = useState('home');
  const [language, setLanguage] = useState(() => {
    const saved = readStorage(LANGUAGE_KEY, 'en');
    return saved === 'ru' || saved === 'en' ? saved : 'en';
  });
  const [bgMode, setBgMode] = useState(() => readStorage(BG_MODE_KEY, 'video'));
  const [avatarMode, setAvatarMode] = useState(() => readStorage(AVATAR_MODE_KEY, 'video'));
  const [bgConfig, setBgConfigState] = useState(() => ({
    brightness: readNumberStorage('themeBrightness', 1.0),
    speed: readNumberStorage('themeSpeed', 1.0),
    theme: readStorage('theme', 'cyber'),
    quality: readStorage('themeQuality', 'balanced')
  }));
  const [themeMode, setThemeMode] = useState(() => readStorage('themeMode', 'manual'));
  const [cycleProgress, setCycleProgress] = useState(0);
  const [showSynth, setShowSynth] = useState(false);
  const isInitialLanguageMount = useRef(true);

  const syncModesForTheme = useCallback((nextTheme) => {
    if (nextTheme === 'cyber') {
      setBgMode('video');
      setAvatarMode('video');
    } else {
      setBgMode('shader');
      setAvatarMode('3d');
    }
  }, []);

  const setBgConfig = useCallback((updater) => {
    setBgConfigState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (next?.theme && next.theme !== prev.theme) {
        syncModesForTheme(next.theme);
      }
      return next;
    });
  }, [syncModesForTheme]);

  // Persistence hooks
  useEffect(() => {
    writeStorage('theme', bgConfig.theme);
  }, [bgConfig.theme]);

  useEffect(() => {
    writeStorage('themeBrightness', bgConfig.brightness);
  }, [bgConfig.brightness]);

  useEffect(() => {
    writeStorage('themeSpeed', bgConfig.speed);
  }, [bgConfig.speed]);

  useEffect(() => {
    writeStorage('themeQuality', bgConfig.quality);
  }, [bgConfig.quality]);

  useEffect(() => {
    writeStorage(BG_MODE_KEY, bgMode);
  }, [bgMode]);

  useEffect(() => {
    writeStorage(AVATAR_MODE_KEY, avatarMode);
  }, [avatarMode]);

  useEffect(() => {
    writeStorage('themeMode', themeMode);
  }, [themeMode]);

  // Analytics: track language switches (skip initial mount) and synth opens
  useEffect(() => {
    if (isInitialLanguageMount.current) {
      isInitialLanguageMount.current = false;
      return;
    }
    trackEvent('language_change', { language });
  }, [language]);

  useEffect(() => {
    if (showSynth) {
      trackEvent('synth_open');
    }
  }, [showSynth]);

  // Chrono Sync logic
  useEffect(() => {
    if (themeMode !== 'chrono') return;

    const updateChronoTheme = () => {
      const hour = new Date().getHours();
      const currentTheme = getChronoTheme(hour);
      if (bgConfig.theme !== currentTheme) {
        setBgConfig(prev => ({ ...prev, theme: currentTheme }));
      }
    };

    updateChronoTheme();
    const interval = setInterval(updateChronoTheme, 10000); // Check every 10 seconds

    return () => clearInterval(interval);
  }, [themeMode, bgConfig.theme, setBgConfig]);

  // Matrix Cycle logic
  useEffect(() => {
    if (themeMode !== 'cycle') {
      return;
    }

    const intervalTime = 100; // Increment every 100ms for smooth progress bar animation
    const duration = 45000; // 45s
    const step = (intervalTime / duration) * 100;

    const timer = setInterval(() => {
      setCycleProgress((prev) => {
        if (prev >= 100) {
          setBgConfig((prevBg) => {
            const currentIndex = themeOrder.indexOf(prevBg.theme);
            const nextIndex = (currentIndex + 1) % themeOrder.length;
            return { ...prevBg, theme: themeOrder[nextIndex] };
          });
          return 0;
        }
        return prev + step;
      });
    }, intervalTime);

    return () => clearInterval(timer);
  }, [themeMode, setBgConfig]);

  // Removed pointermove/scroll listeners so background loads immediately

  // Setup global interaction listeners for AudioContext activation and click sounds
  useEffect(() => {
    AudioService.setupInteractionListeners();

    const handleGlobalClick = () => {
      AudioService.playClick();
    };

    window.addEventListener('click', handleGlobalClick);

    return () => {
      AudioService.cleanupInteractionListeners();
      window.removeEventListener('click', handleGlobalClick);
    };
  }, []);

  // Sync language with document metadata and localStorage
  useEffect(() => {
    try {
      localStorage.setItem(LANGUAGE_KEY, language);
    } catch {
      /* ignore */
    }
    document.documentElement.lang = language;
    const meta = translations[language]?.meta;
    if (meta) {
      document.title = meta.title;
      const description = document.querySelector('meta[name="description"]');
      if (description) description.setAttribute('content', meta.description);
    }
  }, [language]);

  useEffect(() => {
    AudioService.setTheme(bgConfig.theme);
    
    const body = document.body;
    body.className = body.className.replace(/\btheme-\S+/g, '');
    body.classList.add(`theme-${bgConfig.theme}`);
  }, [bgConfig.theme]);



  const scrollTo = (id) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
      setActiveSection(id);
    }
  };

  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.target.tagName.toLowerCase() === 'section' && entry.isIntersecting) {
          setActiveSection(entry.target.id);
        }

        if (entry.target.classList.contains('reveal') && entry.isIntersecting) {
          entry.target.classList.add('active');
        }
      });
    }, { threshold: 0.15 });

    ['home', 'create', 'projects', 'about', 'brain', 'contact'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });

    document.querySelectorAll('.reveal').forEach((el) => observer.observe(el));

    return () => observer.disconnect();
  }, [loading]);

  return (
    <div className={`relative w-full theme-${bgConfig.theme}`}>
      <CustomCursor />
      <BackgroundControls 
        bgConfig={bgConfig} 
        setBgConfig={setBgConfig}
        bgMode={bgMode}
        setBgMode={setBgMode}
        avatarMode={avatarMode}
        setAvatarMode={setAvatarMode}
        setShowSynth={setShowSynth} 
        themeMode={themeMode}
        setThemeMode={setThemeMode}
        cycleProgress={cycleProgress}
        language={language}
      />
      {showSynth && <ModularSynth onClose={() => setShowSynth(false)} />}
      <Suspense fallback={<StaticBackground />}>
        {bgMode === 'video' ? (
          <VideoBackground brightness={bgConfig.brightness} />
        ) : (
          <PlasmaBackground {...bgConfig} />
        )}
      </Suspense>
      <div className="cyber-grid-overlay" />
      <Navbar activeSection={activeSection} scrollTo={scrollTo} language={language} setLanguage={setLanguage} />
      <SpotifyPlayer language={language} />
      <main>
        <Hero theme={bgConfig.theme} profile={profile} loading={loading} scrollTo={scrollTo} language={language} avatarMode={avatarMode} setAvatarMode={setAvatarMode} />
        <WhatICreate language={language} />
        <Projects theme={bgConfig.theme} repos={repos} loading={loading} language={language} />
        <About profile={profile} readme={readme} stats={stats} language={language} />
        <DeferredBrainGraph theme={bgConfig.theme} language={language} />
        <Contact language={language} />
      </main>
      <ScrollToTop />
    </div>
  );
};

export default App;
