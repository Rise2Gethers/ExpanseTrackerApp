import React, {
  createContext,
  useState,
  useContext,
  useMemo,
  useCallback,
} from "react";

interface PreferencesContextType {
  isThemeDark: boolean;
  toggleTheme: () => void;
}

export const PreferencesContext = createContext<PreferencesContextType>({
  isThemeDark: false,
  toggleTheme: () => {},
});

export const PreferencesProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  const [isThemeDark, setIsThemeDark] = useState(false);

  const toggleTheme = useCallback(() => setIsThemeDark((dark) => !dark), []);

  const preferences = useMemo(
    () => ({
      toggleTheme,
      isThemeDark,
    }),
    [isThemeDark, toggleTheme],
  );

  return (
    <PreferencesContext.Provider value={preferences}>
      {children}
    </PreferencesContext.Provider>
  );
};

export const usePreferences = () => useContext(PreferencesContext);
