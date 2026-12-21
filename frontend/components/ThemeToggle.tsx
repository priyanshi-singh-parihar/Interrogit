"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

export default function ThemeToggle() {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const isDark = document.documentElement.classList.contains("dark");
    setDark(isDark);
  }, []);

  const toggleTheme = () => {
    const nextDark = !dark;
    setDark(nextDark);
    document.documentElement.classList.toggle("dark", nextDark);
    try {
      window.localStorage.setItem("interrogit-theme", nextDark ? "dark" : "light");
    } catch {
      // ignore storage access issues
    }
  };

  return (
    <button
      type="button"
      onClick={toggleTheme}
      title={dark ? "Switch to light mode" : "Switch to dark mode"}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#E5E4DF] bg-white text-[#4A4A46] transition hover:bg-[#F2F1EC] hover:text-[#1F1F1D] dark:border-[#2C2C28] dark:bg-[#1B1B19] dark:text-[#D4D3CD] dark:hover:bg-[#252522] dark:hover:text-[#F5F4EF]"
    >
      {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </button>
  );
}
