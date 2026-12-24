# -*- coding: utf-8 -*-
"""Genera un PDF con il sommario (summary) del CV di Piercarlo Schiavo."""
from fpdf import FPDF

OUT = r"C:\Users\pierc\MCV\rattle\Piercarlo_Schiavo_Sommario_CV.pdf"

pdf = FPDF(format="A4")
pdf.add_font("DejaVu", "", r"C:\Windows\Fonts\DejaVuSans.ttf")
pdf.add_font("DejaVu", "B", r"C:\Windows\Fonts\DejaVuSans-Bold.ttf")
pdf.set_auto_page_break(auto=True, margin=18)
pdf.add_page()

# Margini
pdf.set_left_margin(20)
pdf.set_right_margin(20)

# --- Intestazione ---
pdf.set_font("DejaVu", "B", 20)
pdf.cell(0, 10, "Piercarlo Schiavo", ln=1)
pdf.set_font("DejaVu", "", 13)
pdf.set_text_color(80, 80, 80)
pdf.cell(0, 8, "AI Strategy & Transformation Lead", ln=1)
pdf.set_font("DejaVu", "", 10)
pdf.cell(0, 6, "piercarlo.schiavo@gmail.com  |  +39 331 5852661  |  Rubano (PD)", ln=1)
pdf.ln(3)
pdf.set_draw_color(30, 90, 160)
pdf.set_line_width(0.6)
pdf.line(20, pdf.get_y(), 190, pdf.get_y())
pdf.ln(6)
pdf.set_text_color(0, 0, 0)

# --- Sezione Profilo ---
pdf.set_font("DejaVu", "B", 13)
pdf.set_text_color(30, 90, 160)
pdf.cell(0, 8, "PROFILO", ln=1)
pdf.set_text_color(0, 0, 0)
pdf.set_font("DejaVu", "", 10.5)

profilo = (
    "Manager con oltre 35 anni tra direzione d'impresa, vendita tecnica e ingegneria del software, "
    "e da aprile 2024 alla guida di un team AI che progetta, porta in produzione e commercializza "
    "sistemi di AI generativa in contesti regolamentati.\n\n"
    "Lavoro accanto alla propriet\u00e0 e al vertice aziendale per trasformare l'AI in decisioni "
    "d'investimento misurabili: parto da un indicatore che l'azienda gi\u00e0 usa, costruisco la "
    "business case su dati reali, imposto governance e responsabilit\u00e0, e seguo l'adozione "
    "fino ai benefici verificati.\n\n"
    "Ho guidato aziende fino a circa 150 persone con P&L diretto, operato in Italia, Ungheria, "
    "Regno Unito, Moldavia e Hong Kong, e coordinato interlocutori con priorit\u00e0 diverse: "
    "C-level, controllo di gestione, funzioni operative, team tecnici, fornitori e partner "
    "internazionali. Traduco l'AI in linguaggio di business per il vertice e in requisiti precisi "
    "per l'ingegneria, con attenzione costante a AI responsabile, protezione dei dati, GDPR "
    "ed EU AI Act."
)
pdf.multi_cell(0, 5.6, profilo)
pdf.ln(4)

# --- Sezioni competenze ---
sezioni = [
    ("Strategia e roadmap AI",
     "Roadmap pluriennali per fasi (diagnosi, pilota, estensione, consolidamento) con obiettivi "
     "e indicatori misurabili concordati con il controllo di gestione."),
    ("Portafoglio di casi d'uso",
     "Mappatura dei processi, valutazione di valore, fattibilit\u00e0 e rischio, priorit\u00e0; "
     "monitoraggio di avanzamento, adozione e benefici con cruscotti e report periodici."),
    ("Business case e investimenti",
     "Modelli di costo/beneficio su dati di produzione reali (dimensionamento, simulazioni di "
     "costo, scenari di deployment), analisi d'impatto su organizzazione e conto economico."),
    ("Governance e AI responsabile",
     "Registro degli agenti AI, permessi minimi, tracciabilit\u00e0 immutabile, approvazione umana "
     "sulle decisioni critiche, allineamento a EU AI Act e GDPR, sovranit\u00e0 dei dati con modelli self-hosted."),
    ("Conoscenza tecnica AI/GenAI",
     "LLM, agenti con tool calling, RAG, assistenti vocali, integrazione con ERP/CRM, "
     "deployment on-premise, cloud privato e ibrido."),
    ("Change management",
     "Ridisegno delle mansioni, formazione per ruolo, gestione delle obiezioni di sicurezza "
     "e conformit\u00e0 con il vertice e i responsabili della sicurezza."),
]

for titolo, testo in sezioni:
    pdf.set_font("DejaVu", "B", 11)
    pdf.cell(0, 7, titolo, ln=1)
    pdf.set_font("DejaVu", "", 10.5)
    pdf.multi_cell(0, 5.6, testo)
    pdf.ln(2)

# --- Esperienze in una riga ---
pdf.ln(2)
pdf.set_font("DejaVu", "B", 13)
pdf.set_text_color(30, 90, 160)
pdf.cell(0, 8, "ESPERIENZE PRINCIPALI", ln=1)
pdf.set_text_color(0, 0, 0)
pdf.set_font("DejaVu", "", 10.5)

esperienze = [
    ("Head of AI Team \u00b7 BI Solution (2024\u2013oggi)",
     "Verbotek AI (assistente vocale per call center sanitari, SLA ~100%, costi -53%) ed EAIOP (piattaforma di agenti AI enterprise)."),
    ("Manager of Sales \u00b7 BI Solution (2017\u2013oggi)",
     "Relazioni commerciali e sviluppo per servizi operativi e back-office in outsourcing."),
    ("Titolare e Software Architect \u00b7 FIDATEK (2017\u2013oggi)",
     "Consulenza su trasformazione digitale e Industria 4.0; piattaforme di agenti conversazionali."),
    ("Co-fondatore, CFO/CTO \u00b7 Carer Gateway Ltd, UK (2022\u20132023)",
     "Piattaforma assistenti/infermieri con monitoraggio parametri vitali."),
    ("CEO \u00b7 Signodata Kft, Ungheria (2009\u20132017)",
     "Software house per sistemi aziendali Microsoft; progetti e-commerce, fatturazione elettronica, controllo accessi."),
]

for titolo, testo in esperienze:
    pdf.set_font("DejaVu", "B", 11)
    pdf.cell(0, 7, titolo, ln=1)
    pdf.set_font("DejaVu", "", 10.5)
    pdf.multi_cell(0, 5.6, testo)
    pdf.ln(2)

pdf.output(OUT)
print("PDF creato:", OUT)
