import React from "react";
import { createRoot } from "react-dom/client";
import VoiceInterviewTest from "./VoiceInterviewTest.jsx";
import VoiceInterview from "./VoiceInterview.jsx";
import MockInterview from "./pages/MockInterview.jsx";
import "./styles.css";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>{window.location.pathname === "/speaker-test" ? <VoiceInterviewTest /> : window.location.pathname === "/microphone-test" ? <VoiceInterview /> : <MockInterview />}</React.StrictMode>,
);
