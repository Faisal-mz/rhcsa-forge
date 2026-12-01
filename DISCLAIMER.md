# Legal Notices, Trademarks & Exam Disclaimer

## 1. Non-Affiliation & Trademarks
**RHCSA Forge** is an independent, community-built open-source educational project. It is **not affiliated with, endorsed by, sponsored by, or officially connected to Red Hat, Inc.**

- **Red Hat®**, **Red Hat Enterprise Linux®**, **RHEL®**, **RHCSA®**, and **EX200** are trademarks or registered trademarks of Red Hat, Inc. in the United States and other jurisdictions.
- All other product names, logos, and trademarks mentioned in the documentation or code (such as GitHub, OpenRouter, or UI inspirations) remain the property of their respective owners and are referenced strictly for descriptive/nominative educational purposes.

## 2. Original Practice Content & NDA Compliance
- All curriculum modules, labs, procedural quiz tasks, and the capstone mock exam in RHCSA Forge are **original practice exercises** written around publicly published RHCSA (EX200) skill domains.
- This project does **not** contain, reproduce, or distribute confidential exam questions, answers, or braindumps.
- Candidates taking any Red Hat certification exam remain bound by the **Red Hat Certification Confidentiality / Non-Disclosure Agreement (NDA)** and must never submit or share real exam items.

## 3. No Exam Pass Guarantee & Simulator Limitations
- Passing practice quizzes or the 210/300 capstone mock exam in RHCSA Forge is **not a guarantee** that you will pass the official EX200 exam, nor does RHCSA Forge grading reflect official Red Hat exam scoring criteria.
- The built-in **Web Simulator** is a deterministic browser-side model of common Linux administration commands (~70 commands) for learning convenience; it is **not** a real RHEL kernel or OS image and may differ from live RHEL behavior.
- For authentic practice, use the optional **Live SSH VMs** mode against your own authorized RHEL/Rocky/AlmaLinux/Fedora lab VMs (or Red Hat Developer Subscription environments).

## 4. Live SSH VM Mode & Security Responsibility
- When **Live SSH VMs** mode is enabled, commands you run and any **Stage Lab** / **Reboot** actions execute directly on the remote machines you configure via your local `ssh` bridge (`127.0.0.1:8787`).
- Only connect to systems you own or have explicit permission to administer.
- Always snapshot or back up lab VMs before running destructive storage, firewall, boot, or reboot exercises.
- Session passwords entered in the UI are kept strictly in browser memory and never written to `localStorage` or exported progress files; SSH key-based authentication (`1-Click Setup SSH Key`) is recommended.

## 5. Optional AI Coach (BYOK)
- If you configure an optional OpenRouter API key, task prompts and summarized lab state are sent directly from your browser to OpenRouter and your selected model provider under their respective terms and privacy policies. Do not enter sensitive credentials or confidential data into lab prompts or files when using an external AI provider.

## 6. Software Warranty
RHCSA Forge is licensed under the [MIT License](LICENSE) and provided **"AS IS"**, without warranty of any kind.
