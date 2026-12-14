import React, { useState, useEffect } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import Cookies from "js-cookie";
import Login from "./pages/Login";
import Service from "./pages/Service";
import CRM from "./pages/CRM";
import Tasks from "./pages/TaskManager";
import TrendSearch from "./pages/TrendSearch";
import Menu3D from "./pages/3DUXPractice";
import ConstructionSchedule from "./pages/ConstructionSchedule";
import GanttChart from "./pages/GanttChart";
import ServiceSettings from "./pages/ServiceSettings";
import VoiceCharacter from "./pages/VoiceCharacter";

const sampleMenus = [
  { name: "Dashboard", content: '', x: 10, y: 0, z: 0 },
];

const App: React.FC = () => {
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null); // null = チェック中

  useEffect(() => {
    const cookie = Cookies.get("loggedIn");
    setLoggedIn(cookie === "true");
  }, []);

  // クッキー確認中は何も描画しない
  if (loggedIn === null) return null;

  return (
    <Routes>
      <Route path="/login" element={<Login setLoggedIn={setLoggedIn} />} />
      <Route path="/" element={loggedIn ? <Service /> : <Navigate to="/login" />} />
      <Route path="/service/crm" element={loggedIn ? <CRM /> : <Navigate to="/login" />} />
      <Route path="/service/tasks" element={loggedIn ? <Tasks /> : <Navigate to="/login" />} />
      <Route path="/service/aiSearch" element={loggedIn ? <TrendSearch /> : <Navigate to="/login" />} />
      <Route path="/service/3d" element={loggedIn ? <Menu3D menus={sampleMenus} /> : <Navigate to="/login" />} />
      <Route path="/service/construction-schedule" element={loggedIn ? <ConstructionSchedule /> : <Navigate to="/login" />} />
      <Route path="/service/construction-schedule/:projectId" element={loggedIn ? <GanttChart /> : <Navigate to="/login" />} />
      <Route path="/service/settings" element={loggedIn ? <ServiceSettings /> : <Navigate to="/login" />} />
      <Route path="/service/voice-character" element={loggedIn ? <VoiceCharacter /> : <Navigate to="/login" />} />
    </Routes>
  );
};

export default App;
