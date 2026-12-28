# Frappe Products - Deep Feature Inspection
_Excluding services, taking only products_

---

## 1. ERPNext (Open Source ERP)

### 1.1 Accounting Module
**Sub-features:**
- **Multi-subsidiary & Multi-currency Support:** Manage multiple subsidiaries, branches, and currencies in a single system with consolidated reporting
- **General Ledger:** Double-entry bookkeeping system with chart of accounts
- **Accounts Payable:** Track supplier invoices, payments, and aging reports
- **Accounts Receivable:** Manage customer invoices, payments, and aging reports
- **Financial Statements:** Balance sheet, profit & loss, cash flow statements, trial balance
- **Fixed Assets:** Asset registration, depreciation calculations, asset disposal, asset tracking
- **Global Tax & Compliance:** Country-specific tax configurations (GST, VAT, sales tax), tax templates, automated tax calculations
- **Cost Centers & Budgets:** Track expenses by departments/projects, budget vs actual comparisons
- **Payment Entries:** Record incoming and outgoing payments, payment reconciliation
- **Banking Reconciliation:** Match bank statements with system entries

### 1.2 Procurement Module
**Sub-features:**
- **Procure-to-Pay Cycle:** End-to-end procurement workflow from requisition to payment
- **Material Requests:** Create and manage material purchase requests
- **Supplier Management:** Maintain supplier database with contact info, terms, and ratings
- **Purchase Orders:** Create, send, and track purchase orders to suppliers
- **Supplier Scorecards:** Evaluate supplier performance based on delivery, quality, pricing
- **Purchase Receipts:** Record goods received against purchase orders
- **Multi-level Approvals:** Configure approval workflows for purchase orders
- **Supplier Payments:** Process supplier payments with payment terms tracking
- **Supplier Quotations:** Request and compare supplier quotes
- **Supplier Portal:** Allow suppliers to view orders and submit invoices

### 1.3 Sales Module
**Sub-features:**
- **Order-to-Cash:** Complete sales workflow from quotation to payment
- **Sales Orders:** Create and manage customer orders
- **Sales Invoices:** Generate invoices from sales orders or directly
- **Quotations:** Create and send price quotations to customers
- **Pricing Rules:** Configure automatic pricing based on customer groups, quantities, promotions
- **Print Formats:** Customize invoice, order, and quotation layouts
- **Payment Collection:** Record customer payments and reconcile with invoices
- **Salesperson Dashboards:** Track sales performance, targets, and commissions
- **Customer Credit Management:** Set credit limits and monitor outstanding balances
- **Delivery Notes:** Track product deliveries to customers

### 1.4 CRM Module (within ERPNext)
**Sub-features:**
- **Lead Management:** Capture and qualify potential customers
- **Opportunities:** Track sales opportunities through pipeline stages
- **Contact Management:** Maintain customer contact database
- **Multi-territory Sales:** Organize sales by regions, territories, or sales persons
- **SLA Management:** Define and track service level agreements
- **Newsletters:** Send email campaigns to customer segments
- **Campaign Management:** Track marketing campaigns and ROI
- **Competitor Analysis:** Maintain competitor database and intelligence

### 1.5 Stock/Inventory Module
**Sub-features:**
- **Item Master:** Comprehensive product/item database with variants, attributes, and specifications
- **Warehouse Management:** Multiple warehouse locations, bin management, stock transfers
- **Serial & Batch Tracking:** Track individual items by serial number or manufacturing batch
- **Stock Ledger:** Real-time inventory balance tracking across all warehouses
- **Stock Entries:** Receipts, deliveries, transfers, rejections, material issues
- **Item Defaults:** Set default supplier, customer, pricing, warehouse for each item
- **Inventory Reports:** Stock balance, stock aging, stock movement, expired batch reports
- **Stock Reconciliation:** Adjust inventory with reason codes and approval
- **Material Requirements Planning (MRP):** Calculate material requirements for production
- **Batch-wise Valuation:** FIFO, LIFO, Moving Average, and Serial No valuation methods

### 1.6 Manufacturing Module
**Sub-features:**
- **Bill of Materials (BOM):** Multi-level BOM with variants, operations, and materials
- **Production Planning:** Plan production based on sales orders, forecasts, or stock
- **Work Orders:** Create and manage production orders with operations
- **Job Cards:** Detailed instructions for each operation/step
- **Subcontracting:** Send materials to external vendors for processing
- **Quality Checks:** Quality inspections at raw material, in-process, and finished goods stages
- **Work-in-Progress Tracking:** Monitor partially completed production
- **Manufacturing Reports:** Production plan summary, work order report, BOM overview
- **Capacity Planning:** Track machine and labor capacity utilization
- **Scrap Management:** Record and track production waste and scrap

### 1.7 Projects Module
**Sub-features:**
- **Project & Task Tracking:** Create projects with tasks, timelines, Gantt charts
- **Revenue Recognition:** Recognize revenue as per project milestones or completion percentage
- **Expense Tracking:** Track project expenses, categorize, and link to billing
- **Timesheet Tracking:** Record employee time on projects and tasks
- **Project Billing:** Generate invoices based on project milestones or timesheets
- **Inventory Tracking for Projects:** Track materials consumed in projects
- **Cashflow Management:** Monitor project cash flow, expected revenue, and costs
- **Project Templates:** Reusable project structures for similar projects
- **Project Costing:** Track actual vs budgeted costs
- **Resource Allocation:** Assign team members and track utilization

### 1.8 Point of Sale (POS) Module
**Sub-features:**
- **Cloud-based POS:** Access POS from any device with internet connection
- **Multi-store Support:** Manage multiple POS locations/stores
- **Collections & Invoicing:** Process customer payments, generate invoices/receipts
- **Shift Management:** Track POS operator shifts, opening/closing cash
- **POS Profiles:** Configure POS interface per store or user
- **Print Formats:** Customize receipt layouts with store branding
- **Offline Mode:** Continue operations during internet connectivity loss
- **Loyalty Programs:** Implement customer loyalty and reward programs
- **Discounts & Promotions:** Apply discounts, coupon codes, and promotional pricing
- **Payment Methods:** Support multiple payment modes (cash, card, digital wallets)

### 1.9 Quality Module
**Sub-features:**
- **Quality Assurance Plans:** Define quality parameters and inspection criteria
- **Quality Inspections:** Conduct inspections at different stages (incoming, in-process, final)
- **Quality Templates:** Reusable inspection templates with parameters
- **Non-conformance Reporting:** Record and track quality issues and deviations
- **Quality Analytics & Reports:** Quality trends, defect analysis, supplier quality performance
- **End-to-end Material Flow Checks:** Quality gates throughout production
- **Quality Objectives:** Set and track quality goals and targets
- **Instrument Calibration:** Track calibration schedules for testing equipment
- **Corrective & Preventive Actions (CAPA):** Document and track quality improvements
- **Quality Documents:** Maintain quality manuals, SOPs, and certifications

### 1.10 Support Module (within ERPNext)
**Sub-features:**
- **Auto-assign Tickets:** Automatically assign support tickets to agents
- **SLA Management:** Define response time and resolution time targets
- **Customer Portal:** Self-service portal for customers to create and track tickets
- **Maintenance Visits:** Schedule and track maintenance visits and AMC contracts
- **Knowledge Base:** Create and manage FAQ and troubleshooting articles
- **Integrated Invoicing:** Bill support services directly from tickets
- **Warranty Management:** Track product warranties and service entitlements
- **Support Metrics:** First response time, average resolution time, CSAT scores
- **Contract Management:** Manage annual maintenance contracts (AMC)
- **Spare Parts Management:** Track spare parts inventory for support operations

### Platform Features (ERPNext)
- **No-code/Low-code Builder:** Drag-and-drop form and report creation
- **Mobile-friendly:** Full ERP functionality from mobile devices
- **Customizable:** Forms, reports, print formats, dashboards all customizable
- **Approval Workflows:** Multi-level approval processes on any document
- **Roles & Permissions:** Granular access control by role, user, or document
- **API-first Architecture:** REST APIs for all operations, easy integration
- **Multi-language Support:** Interface and documents in multiple languages
- **Email Integration:** Send/receive emails from ERPNext, link to documents
- **Document Attachments:** Attach files to any document
- **Version Control:** Track changes to documents over time

---

## 2. Frappe HR (HR & Payroll Management)

### 2.1 Recruitment Module
**Sub-features:**
- **Job Posting:** Create and publish job openings on career page and job portals
- **Applicant Tracking:** Track candidates through hiring pipeline
- **Resume Parsing:** Extract candidate information from resumes automatically
- **Interview Scheduling:** Schedule interviews with panel members, send calendar invites
- **Job Offers:** Generate offer letters, track offer acceptance
- **Employee Onboarding:** Convert hired candidates to employees with complete profile
- **Recruitment Analytics:** Time-to-hire, cost-per-hire, source effectiveness
- **Talent Pool:** Maintain database of potential candidates for future openings
- **Employee Referrals:** Track referral programs and referrals
- **Background Verification:** Integrate with verification services

### 2.2 Employee Lifecycle Module
**Sub-features:**
- **Employee Onboarding:** Structured onboarding checklists, document collection
- **Employee Database:** Comprehensive employee records with personal, professional, and document details
- **Transfers:** Manage employee transfers between departments, locations, or companies
- **Promotions:** Track promotions with salary revisions and effective dates
- **Exit Management:** Structured exit process with exit interviews, knowledge transfer
- **Full & Final Settlement:** Calculate and process final dues, bonus, leave encashment
- **Relocation Management:** Track employee relocations and associated costs
- **Employee Documents:** Store contracts, certifications, ID proofs, agreements
- **Birthday & Anniversary Reminders:** Automated notifications for celebrations
- **Employee Self-service:** Employees update personal info, download payslips, apply for leaves

### 2.3 Shifts & Attendance Module
**Sub-features:**
- **Shift Management:** Define shifts with timing, break schedules, grace periods
- **Roster Management:** Assign shifts to employees, manage shift rotations
- **Mobile Check-ins:** Employees check-in via mobile app with GPS location
- **Biometric Integration:** Integrate with biometric attendance devices
- **Auto Attendance:** Automatic attendance marking based on check-in/check-out
- **Attendance Corrections:** Employees submit corrections with manager approval
- **Late Mark & Early Out:** Configure thresholds and penalties
- **Overtime Tracking:** Track and calculate overtime hours automatically
- **Attendance Reports:** Daily, monthly, and custom attendance reports
- **Geofencing:** Restrict check-in to specific locations

### 2.4 Leave Management Module
**Sub-features:**
- **Leave Types:** Define leave categories (casual, sick, earned, unpaid, maternity, paternity)
- **Leave Policies:** Configure leave allocation, accrual, carry-forward rules
- **Leave Applications:** Employees apply for leave online
- **Leave Approval Workflow:** Multi-level approval based on leave type, duration
- **Leave Allocation:** Automatic and manual leave allocation per year/quarter
- **Leave Encashment:** Calculate and process leave encashment as per policy
- **Holiday Calendar:** Manage company holidays, optional holidays
- **Leave Ledger:** Track leave balance, used, and remaining
- **Compensatory Off:** Track extra work days for compensatory time off
- **Leave History:** Complete leave history for each employee

### 2.5 Expense Management Module
**Sub-features:**
- **Expense Claims:** Employees submit expense reports with receipts
- **Expense Policies:** Define reimbursement rules, limits, and categories
- **Advance Requests:** Employees request salary advances
- **Travel Management:** Track travel bookings, itineraries, and expenses
- **Expense Approval:** Multi-level expense approval workflow
- **Reimbursement Processing:** Process approved expenses in payroll cycle
- **Expense Categories:** Categorize expenses (travel, meals, accommodation, entertainment)
- **Receipt Management:** Upload and attach receipt images/documents
- **Expense Reports:** Expense analysis by employee, department, category
- **Budget Tracking:** Track expenses against department budgets

### 2.6 Performance Management Module
**Sub-features:**
- **Goal Setting:** Employees set goals aligned with company objectives
- **Key Result Areas (KRAs):** Define measurable key result areas
- **Appraisal Cycles:** Configure appraisal frequency (quarterly, half-yearly, annual)
- **Self Assessment:** Employees assess their own performance
- **Manager Assessment:** Managers evaluate employee performance
- **360-degree Feedback:** Collect feedback from peers, reports, and stakeholders
- **Performance Reviews:** Document performance discussions and feedback
- **Appraisal Templates:** Customizable appraisal forms and rating scales
- **Performance Improvement Plans (PIP):** Create plans for underperforming employees
- **Recognition & Rewards:** Track and recognize top performers

### 2.7 Payroll Module
**Sub-features:**
- **Salary Structures:** Define salary components (basic, HRA, allowances, deductions)
- **Salary Slips:** Generate and distribute monthly/weekly payslips
- **Employee Loans:** Manage employee loan applications, approvals, and deductions
- **Payroll Processing:** Automated payroll calculation with all components
- **Salary Revisions:** Process salary hikes with effective dates
- **Bonus & Incentives:** Calculate and disburse bonuses and incentives
- **Payroll Journal Entries:** Automatic accounting entries for payroll
- **Payment Modes:** Support bank transfer, cheque, cash payment methods
- **Payroll Reports:** Salary register, PF/ESI reports, tax reports
- **Retro Salary Entries:** Handle arrears and retroactive salary adjustments

### 2.8 Payroll Tax & Reports Module
**Sub-features:**
- **Tax Calculation:** Automatic income tax calculation based on regimes (old/new)
- **Tax Exemptions:** Configure tax exemptions, deductions, and investments
- **PF/ESI Calculations:** Automatic Provident Fund and ESI calculations
- **Professional Tax:** State-wise professional tax calculations
- **TDS Calculation:** Tax Deducted at Source calculations and deposits
- **Tax Reports:** Form 16, tax computation sheets, investment proofs
- **Statutory Compliance:** Compliance with labor laws and regulations
- **Regional Tax Configurations:** Country and state-specific tax rules
- **Tax Planning Reports:** Project annual tax liability
- **Compliance Calendar:** Track statutory due dates and filings

### 2.9 Mobile App Module
**Sub-features:**
- **Employee Self-service:** Access HR functions from mobile app
- **Attendance Check-in/out:** Mark attendance via mobile
- **Leave Applications:** Apply for leave from mobile
- **Payslip Access:** View and download payslips
- **Expense Claims:** Submit expense reports with photo receipts
- **Notifications:** Push notifications for approvals, reminders, announcements
- **Team Calendar:** View team leave calendar and holidays
- **Profile Management:** Update personal information from mobile
- **Document Access:** View employee documents from mobile
- **Performance Reviews:** Complete appraisals from mobile

### Platform Features (Frappe HR)
- **100% Open Source:** No licensing fees, full source code access
- **No Per-user Pricing:** Cost doesn't increase with team size
- **Low-code/No-code Customization:** Custom fields, forms, reports without coding
- **Integrated Accounting:** Direct integration with ERPNext for seamless accounting
- **Role-based Permissions:** Granular access control for HR data
- **Multi-company Support:** Manage HR for multiple legal entities
- **Workflow Automation:** Automated approval processes and notifications
- **API Access:** REST APIs for integration with other systems
- **Data Import/Export:** Bulk import employees, exports for analysis
- **Audit Trail:** Track all changes to employee records

---

## 3. Learning (Frappe LMS) - Learning Management System

### 3.1 Course Management Module
**Sub-features:**
- **Course Creation:** Create courses with modules, lessons, and multimedia content
- **Course Catalog:** Public and private course catalogs for learners
- **Course Structure:** Organize content into modules, chapters, and lessons
- **Course Materials:** Upload documents, presentations, resources
- **Video Lessons:** Upload and stream video content with progress tracking
- **Learning Paths:** Sequence courses for specific roles, teams, or goals
- **Course Prerequisites:** Set prerequisite courses for advanced courses
- **Course Pricing:** Free, paid, or subscription-based courses
- **Course Scheduling:** Schedule course start dates and durations
- **Course Categories & Tags:** Organize courses by topics and difficulty levels

### 3.2 Assignment & Assessment Module
**Sub-features:**
- **Assignment Creation:** Create assignments with instructions, deadlines
- **Assignment Submission:** Learners submit work (text, files, links)
- **Assignment Grading:** Instructors grade and provide feedback
- **Pass/Fail Assessment:** Simple pass/fail marking system
- **Rubric-based Grading:** Detailed grading criteria and scoring
- **Quiz Timer:** Set time limits for quizzes
- **Pass Mark Configuration:** Set minimum passing percentage
- **Code Exercises:** Programming exercises with automated code checking
- **Auto-graded Quizzes:** Multiple choice, true/false with instant feedback
- **Assignment Analytics:** Submission rates, average scores, completion trends

### 3.3 Discussion & Collaboration Module
**Sub-features:**
- **Lesson Discussions:** Comment threads within each lesson
- **Course Discussions:** Course-wide discussion forums
- **Q&A Section:** Question and answer format for clarifications
- **Peer Discussions:** Learner-to-learner collaboration
- **Instructor Responses:** Instructor answers and guidance
- **Discussion Notifications:** Notify users of new replies and mentions
- **Discussion Moderation:** Moderate and manage discussion content
- **Rich Text Support:** Formatted text, code snippets, images in discussions
- **Upvotes/Reactions:** React to helpful comments
- **Discussion Search:** Search across all discussions

### 3.4 Certification Module
**Sub-features:**
- **Certificate Generation:** Automatically generate certificates on course completion
- **Certificate Templates:** Customize certificate designs and branding
- **Certified Members Page:** Public list of certified learners
- **Open to Work Badge:** Mark certified members as "open to work"
- **Certificate Verification:** Verify certificate authenticity
- **Badge System:** Award badges for milestones and achievements
- **LinkedIn Integration:** Share certificates on LinkedIn profile
- **Certificate Expiry:** Set validity period for time-sensitive certifications
- **Continuing Education:** Track certifications requiring renewal
- **Certificate Analytics:** Certification completion rates and trends

### 3.5 Job Board Module
**Sub-features:**
- **Job Posting:** Companies post job openings
- **Job Application:** Learners apply with resume and cover letter
- **Job Search & Filters:** Search jobs by role, location, company, skills
- **Applicant Tracking:** Track application status and employer responses
- **Job Alerts:** Notify learners of relevant job openings
- **Employer Profiles:** Company profiles with culture, benefits, reviews
- **Job Recommendations:** AI-powered job recommendations based on skills
- **Job Analytics:** Application rates, hiring trends, popular roles
- **Featured Jobs:** Highlight premium job postings
- **Job Categories:** Organize jobs by industry, role type, experience level

### 3.6 Video Lessons Module
**Sub-features:**
- **Video Upload:** Upload video lessons (MP4, MOV, etc.)
- **Video Streaming:** Smooth streaming with adaptive quality
- **Video Progress Tracking:** Track how much of each video is watched
- **Video Notes:** Take timestamped notes while watching
- **Playback Speed Control:** Adjust video playback speed
- **Video Captions:** Add subtitles for accessibility
- **Video Playlists:** Organize videos into playlists
- **Video Completion Criteria:** Set minimum watch time for completion
- **Interactive Video:** Add quizzes or questions within video
- **Video Analytics:** Watch time, completion rates, popular sections

### 3.7 Reporting & Insights Module
**Sub-features:**
- **Course Completion Reports:** Track learner progress and completion rates
- **Learner Performance Reports:** Individual and cohort performance analysis
- **Assessment Analytics:** Quiz scores, assignment grades, pass rates
- **Engagement Metrics:** Login frequency, time spent, activity levels
- **Course Feedback Reports:** Learner ratings and reviews
- **Instructor Reports:** Teaching effectiveness, student feedback
- **Learning Path Progress:** Track progress through learning paths
- **Certification Reports:** Certifications issued, renewal tracking
- **Job Placement Reports:** Job applications, placements, employer feedback
- **Custom Reports:** Build custom reports with drag-and-drop interface

### 3.8 Monetization Module
**Sub-features:**
- **Course Pricing Models:** One-time purchase, subscription, freemium
- **Payment Gateway Integration:** Stripe, PayPal, Razorpay integration
- **Discount Codes:** Create promotional discounts and coupons
- **Affiliate Program:** Earn commissions by referring students
- **Corporate Training Packages:** Bulk licensing for organizations
- **Revenue Analytics:** Track revenue by course, instructor, time period
- **Payment Tracking:** Monitor payments, refunds, chargebacks
- **Invoicing:** Generate invoices for course purchases
- **Tax Calculation:** GST/VAT on course sales
- **Pricing Strategies:** Dynamic pricing, early bird discounts

### 3.9 Mobile Access Module
**Sub-features:**
- **Mobile App Installation:** Install as native app on iOS and Android
- **Offline Access:** Download lessons for offline viewing
- **Mobile Notifications:** Push notifications for new lessons, assignments
- **Mobile Video Playback:** Optimized video streaming on mobile
- **Mobile Assignment Submission:** Submit assignments from mobile
- **Mobile Discussions:** Participate in discussions from mobile app
- **Mobile Progress Sync:** Sync progress across devices
- **Mobile Certificates:** View and share certificates from mobile
- **Biometric Login:** Face ID / fingerprint authentication
- **Mobile Optimized UI:** Touch-friendly interface designed for phones

### 3.10 Integration & Customization Module
**Sub-features:**
- **API Access:** REST APIs for LMS integration
- **Single Sign-On (SSO):** Integrate with existing identity providers
- **Calendar Integration:** Sync course schedules with Google Calendar, Outlook
- **Email Integration:** Automated email notifications and reminders
- **Zoom/Meet Integration:** Schedule live classes with video conferencing tools
- **HR System Integration:** Integrate with Frappe HR for employee training
- **Custom Branding:** Customize LMS with logo, colors, fonts
- **Custom Fields:** Add custom fields to courses, assignments, learners
- **Custom Reports:** Build custom analytics and reports
- **Webhooks:** Trigger external actions on LMS events

### Platform Features (Learning)
- **Unlimited Learners:** No per-learner pricing
- **100% Open Source:** Full source code access (AGPL-3.0)
- **Self-hosting:** Deploy on your own infrastructure or Frappe Cloud
- **Multi-language Support:** Interface and content in multiple languages
- **Accessibility:** WCAG compliant for accessibility
- **White-label Solution:** Rebrand LMS as your own
- **Scalable Architecture:** Handle thousands of concurrent learners
- **Community Support:** Active community forum and documentation
- **Regular Updates:** Frequent feature updates and security patches
- **GitHub Repository:** 3.5K+ stars, 80+ contributors

---

## 4. Insights (Business Intelligence & Analytics)

### 4.1 Data Connection Module
**Sub-features:**
- **Database Connectors:** Connect to MySQL, PostgreSQL, MariaDB databases
- **Spreadsheet Integration:** Import data from Excel, CSV, Google Sheets
- **API Data Sources:** Fetch data from REST APIs
- **Frappe App Integration:** Direct connection to ERPNext, HR, CRM data
- **Data Merging:** Join and merge datasets from multiple sources
- **Real-time Data Sync:** Keep data updated automatically
- **Data Refresh Scheduling:** Schedule automatic data refresh
- **Custom Query Data:** Write SQL queries to fetch data
- **Data Source Management:** Manage multiple data connections
- **Connection Testing:** Test data source connectivity

### 4.2 Query Builder Module
**Sub-features:**
- **Visual Query Builder:** Build queries without writing SQL
- **Filter Conditions:** Add filters to focus on specific data
- **Column Selection:** Choose specific columns to include
- **Aggregation Functions:** SUM, AVG, COUNT, MIN, MAX operations
- **Custom Formulas:** Create calculated fields with custom formulas
- **Join Operations:** Join tables from same or different sources
- **Group By:** Group data by categories for summarization
- **Sort & Order:** Sort results by any column
- **Subqueries:** Create nested queries for complex logic
- **Query Templates:** Save and reuse common queries

### 4.3 Chart & Visualization Module
**Sub-features:**
- **Chart Type Selection:** Bar, line, pie, area, scatter, funnel, heatmap, etc.
- **Auto Chart Suggestions:** AI-powered chart type recommendations
- **Chart Customization:** Colors, fonts, legends, titles
- **Reference Lines:** Add benchmark or target lines
- **Data Labels:** Show values on chart elements
- **Interactive Charts:** Drill-down, tooltips, hover details
- **Chart Layouts:** Adjust chart dimensions and positioning
- **Multi-series Charts:** Plot multiple data series on one chart
- **Chart Themes:** Predefined color schemes and themes
- **Chart Export:** Download charts as PNG, SVG images

### 4.4 Dashboard Module
**Sub-features:**
- **Dashboard Creation:** Organize charts into dashboards
- **Dashboard Layout:** Grid-based layout with drag-and-drop
- **Real-time Updates:** Live data updates on dashboards
- **Dashboard Filters:** Global and chart-specific filters
- **Dashboard Sharing:** Share dashboards internally and externally
- **Dashboard Alerts:** Set up alerts for data changes
- **Dashboard Scheduling:** Email dashboards on schedule
- **Dashboard Themes:** Customize dashboard appearance
- **Dashboard Links:** Link charts to other dashboards or reports
- **Dashboard Permissions:** Control who can view/edit dashboards

### 4.5 Pivot Table Module
**Sub-features:**
- **Pivot Table Creation:** Summarize data with pivot tables
- **Row & Column Fields:** Drag fields to rows and columns
- **Value Fields:** Aggregate values with SUM, AVG, COUNT
- **Pivot Table Formatting:** Customize pivot table appearance
- **Subtotals & Grand Totals:** Show row and column totals
- **Pivot Table Filtering:** Filter pivot table data
- **Pivot Table Export:** Export pivot tables to Excel
- **Hierarchical Data:** Expand/collapse hierarchical data
- **Conditional Formatting:** Highlight cells based on values
- **Pivot Table Templates:** Save and reuse pivot configurations

### 4.6 Reporting Module
**Sub-features:**
- **Report Builder:** Create reports with drag-and-drop interface
- **Scheduled Reports:** Send reports via email automatically
- **Report Templates:** Predefined report templates
- **Report Formats:** PDF, Excel, CSV export options
- **Report Distribution:** Email reports to stakeholders
- **Report Scheduling:** Daily, weekly, monthly report schedules
- **Report Parameters:** Make reports parameterized and interactive
- **Report History:** View previously generated reports
- **Report Permissions:** Control report access by role
- **Custom Report Scripts:** Add custom logic to reports

### 4.7 Data Model Module
**Sub-features:**
- **Data Model Creation:** Build reusable data models
- **Relationship Mapping:** Define relationships between datasets
- **Calculated Columns:** Create computed fields in data models
- **Data Transformation:** Clean and transform data
- **Data Validation:** Validate data quality and integrity
- **Data Model Versioning:** Track changes to data models
- **Reusable Models:** Use data models across multiple reports
- **Data Lineage:** Track data source to report flow
- **Data Dictionary:** Document data models and fields
- **Data Model Permissions:** Control access to data models

### 4.8 Alert & Notification Module
**Sub-features:**
- **Threshold Alerts:** Alert when values exceed/under thresholds
- **Trend Alerts:** Alert on significant data changes
- **Alert Rules:** Define custom alert conditions
- **Alert Channels:** Email, Slack, webhooks, in-app notifications
- **Alert Escalation:** Escalate alerts based on severity
- **Alert History:** Track past alerts and responses
- **Alert Suppression:** Temporarily disable alerts
- **Alert Templates:** Customize alert message formats
- **Alert Dashboards:** View all active alerts
- **Alert Analytics:** Alert frequency and resolution tracking

### 4.9 Collaboration Module
**Sub-features:**
- **Dashboard Sharing:** Share dashboards with team members
- **Report Comments:** Add comments to reports and dashboards
- **Collaborative Editing:** Multiple users edit dashboards
- **Discussion Threads:** Discuss data insights within platform
- **Mentions:** @mention team members in comments
- **Version History:** Track dashboard and report changes
- **Change Notifications:** Notify of changes to shared dashboards
- **Comments on Charts:** Comment on specific chart elements
- **Feedback Collection:** Gather feedback on reports
- **Review Workflows:** Approve dashboards before publishing

### 4.10 Security & Permissions Module
**Sub-features:**
- **Role-based Access Control:** Control access by user roles
- **Row-level Security:** Filter data based on user attributes
- **Data Encryption:** Encrypt data at rest and in transit
- **Audit Logs:** Track user access and changes
- **SSO Integration:** Single sign-on with identity providers
- **API Key Management:** Manage API access keys
- **Data Masking:** Mask sensitive data in reports
- **IP Restrictions:** Restrict access by IP address
- **Session Management:** Control session duration and timeout
- **Compliance Reports:** Generate compliance and audit reports

### Platform Features (Insights)
- **No-code Interface:** Build reports and dashboards without SQL
- **Real-time Data:** Live data updates and insights
- **Unlimited Data Sources:** Connect to multiple data sources
- **Auto-updating Reports:** Reports update when data changes
- **Responsive Dashboards:** View on desktop, tablet, mobile
- **Export Options:** Export to PDF, Excel, PNG, CSV
- **API Access:** Programmatic access to Insights data
- **Multi-language Support:** Interface in multiple languages
- **Open Source:** Full source code access
- **Cloud or Self-hosted:** Deploy on Frappe Cloud or your infrastructure

---

## 5. CRM (Customer Relationship Management)

### 5.1 Lead Capture Module
**Sub-features:**
- **Web Form Integration:** Capture leads from website contact forms
- **WhatsApp Lead Capture:** Convert WhatsApp chats to leads
- **Email to Lead:** Auto-create leads from incoming emails
- **Facebook Lead Ads:** Sync leads from Facebook ad campaigns
- **Phone Call Logging:** Log phone calls as potential leads
- **Lead Import:** Bulk import leads from CSV/Excel
- **Manual Lead Entry:** Create leads manually in CRM
- **Lead Source Tracking:** Track lead origin (web, referral, campaign)
- **Duplicate Lead Prevention:** Identify and merge duplicate leads
- **Lead Assignment Rules:** Auto-assign leads to sales representatives

### 5.2 Lead Management Module
**Sub-features:**
- **Lead Qualification:** Assess lead quality and fit
- **Lead Enrichment:** Auto-fill lead details from website, LinkedIn
- **Lead Scoring:** Score leads based on behavior and fit
- **Lead Nurturing:** Send automated follow-up sequences
- **Lead Segmentation:** Segment leads by industry, size, location
- **Lead Conversion:** Convert qualified leads to deals/contacts
- **Lead Status Tracking:** Track lead stage through pipeline
- **Lead Notes & History:** Maintain complete lead interaction history
- **Lead Reassignment:** Reassign leads between representatives
- **Lead Analytics:** Conversion rates, lead source effectiveness

### 5.3 Contact & Organization Management Module
**Sub-features:**
- **Contact Database:** Maintain complete contact information
- **Organization Profiles:** Company details, industry, size, revenue
- **Contact-Organization Linking:** Link contacts to organizations
- **Multiple Contacts per Organization:** Track all stakeholders in a company
- **Contact Roles:** Define roles (decision maker, influencer, user)
- **Communication History:** Track all emails, calls, meetings
- **Social Media Integration:** Link LinkedIn, Twitter profiles
- **Contact Segmentation:** Group contacts by criteria
- **Contact Tags:** Tag contacts for quick filtering
- **Contact Merge:** Merge duplicate contact records

### 5.4 Deal Management Module
**Sub-features:**
- **Deal Creation:** Create deals from leads or manually
- **Deal Pipeline:** Visualize deals through sales stages
- **Deal Value Calculation:** Auto-calculate from products/services
- **Deal Stages:** Customizable pipeline stages (Prospecting, Proposal, Negotiation, Closed)
- **Probability Weighting:** Assign win probability to each stage
- **Deal Tasks:** Create tasks and to-dos for deals
- **Deal Notes:** Document deal discussions and updates
- **Deal Team:** Assign multiple team members to deals
- **Competitor Tracking:** Track competitors in each deal
- **Deal Analytics:** Win rate, average deal size, sales cycle length

### 5.5 Communication Module
**Sub-features:**
- **Email Integration:** Send and receive emails from CRM
- **Email Templates:** Predefined email templates for common scenarios
- **Email Tracking:** Track opens, clicks, responses
- **Call Logging:** Log phone calls with duration, notes, recordings
- **WhatsApp Integration:** Send and receive WhatsApp messages
- **SMS Integration:** Send SMS to contacts
- **Meeting Scheduling:** Schedule and track meetings
- **Communication Timeline:** Chronological view of all interactions
- **Shared Inbox:** Team access to shared communication channels
- **Communication Analytics:** Response time, engagement metrics

### 5.6 Product & Quotation Module
**Sub-features:**
- **Product Catalog:** Maintain product/service database
- **Price Books:** Different pricing for customer segments
- **Quotation Creation:** Generate professional quotations
- **Product Configuration:** Configure products with options and add-ons
- **Discount Management:** Apply discounts and promotional pricing
- **Quote Templates:** Customize quotation formats
- **Quote Versions:** Track quote revisions
- **Quote Approval:** Multi-level quotation approval workflow
- **Quote to Invoice:** Convert approved quotes to invoices (ERPNext integration)
- **Quote Analytics:** Quote conversion rates, average quote value

### 5.7 Follow-up & Automation Module
**Sub-features:**
- **Task Management:** Create and assign follow-up tasks
- **Reminder Notifications:** Automatic reminders for pending tasks
- **Recurring Tasks:** Set up recurring follow-ups
- **Email Sequences:** Automated email drip campaigns
- **Workflow Automation:** Automate repetitive CRM tasks
- **Activity Timeline:** Track all customer interactions
- **SLA Tracking:** Track response time SLAs
- **Escalation Rules:** Auto-escalate if SLA breached
- **Calendar Integration:** Sync CRM tasks with external calendars
- **Automation Analytics:** Task completion rates, automation ROI

### 5.8 Reporting & Dashboard Module
**Sub-features:**
- **Sales Dashboard:** Overview of sales pipeline and performance
- **Won/Lost Reports:** Analyze successful and failed deals
- **Sales Forecasting:** Predict future sales based on pipeline
- **Salesperson Performance:** Individual and team performance metrics
- **Pipeline Analysis:** Deal distribution across stages
- **Revenue Reports:** Revenue by product, region, salesperson
- **Conversion Reports:** Lead-to-deal, deal-to-customer conversion rates
- **Activity Reports:** Calls, emails, meetings by team member
- **Custom Reports:** Build custom sales reports
- **Scheduled Reports:** Email reports on schedule

### 5.9 Customization Module
**Sub-features:**
- **Custom Fields:** Add fields to leads, deals, contacts
- **Custom Forms:** Customize form layouts
- **Custom Views:** Create custom list and detail views
- **Custom Pipelines:** Define multiple sales pipelines
- **Custom Stages:** Configure pipeline stages
- **Custom Workflows:** Build custom approval processes
- **Custom Reports:** Create custom report types
- **Validation Rules:** Enforce data quality rules
- **Field-level Permissions:** Control field visibility and edit rights
- **Branding:** Customize CRM with company logo and colors

### 5.10 Integration Module
**Sub-features:**
- **ERPNext Integration:** Seamless integration with ERPNext for quotes, invoices
- **Email Client Integration:** Sync with Outlook, Gmail
- **Calendar Integration:** Sync with Google Calendar, Outlook Calendar
- **Marketing Automation Integration:** Connect with marketing tools
- **Payment Gateway Integration:** Process payments and track revenue
- **API Access:** REST APIs for custom integrations
- **Webhook Support:** Trigger external actions on CRM events
- **Data Import/Export:** Bulk import/export CRM data
- **Third-party App Marketplace:** Connect with external apps
- **Single Sign-On (SSO):** Integrate with identity providers

### Platform Features (CRM)
- **Unlimited Users:** No per-user pricing
- **Mobile Responsive:** Full CRM access on mobile devices
- **Open Source:** 100% open source with full code access
- **Offline Mode:** Access CRM data offline
- **Multi-currency Support:** Handle deals in multiple currencies
- **Multi-language Support:** Interface in multiple languages
- **Audit Trail:** Track all changes to records
- **Data Import Wizard:** Simplified data migration
- **Email Signatures:** Custom email signatures for each user
- **Kanban View:** Visual pipeline management

---

## 6. Helpdesk (Customer Support & Ticketing System)

### 6.1 Ticket Management Module
**Sub-features:**
- **Email to Ticket:** Auto-create tickets from support emails
- **Web Form Tickets:** Capture tickets from website contact forms
- **Phone Call Tickets:** Log support calls as tickets
- **Chat to Ticket:** Convert chat conversations to tickets
- **Ticket Creation:** Manual ticket creation by agents
- **Ticket Assignment:** Assign tickets to agents or teams
- **Ticket Status:** Track ticket status (Open, In Progress, Resolved, Closed)
- **Ticket Priority:** Set priority levels (Low, Medium, High, Urgent)
- **Ticket Categories:** Categorize tickets by type, product, issue
- **Ticket Merging:** Merge duplicate tickets
- **Ticket History:** Complete ticket interaction timeline
- **Internal Notes:** Add private notes visible only to agents
- **Ticket Attachments:** Upload files, screenshots, logs to tickets

### 6.2 SLA (Service Level Agreement) Module
**Sub-features:**
- **SLA Policies:** Define response time and resolution time targets
- **SLA Tracking:** Monitor SLA compliance in real-time
- **First Response SLA:** Track initial response time
- **Resolution SLA:** Track time to resolution
- **SLA Breach Alerts:** Notify when SLA at risk or breached
- **SLA Reports:** SLA compliance rates by agent, team, priority
- **Business Hours Configuration:** Define business hours for SLA calculation
- **Holiday Calendar:** Exclude holidays from SLA timers
- **SLA Pause:** Pause SLA timers when waiting for customer
- **SLA Escalation:** Auto-escalate on SLA breach

### 6.3 Assignment Rules Module
**Sub-features:**
- **Round Robin Assignment:** Distribute tickets evenly among agents
- **Skill-based Routing:** Route tickets based on agent skills
- **Territory-based Routing:** Assign tickets by customer location
- **Product-based Routing:** Route tickets to product specialists
- **Load Balancing:** Balance ticket load among agents
- **Escalation Rules:** Auto-escalate tickets to managers
- **Backup Assignment:** Reassign if primary agent unavailable
- **Vacation Handoff:** Auto-reassign tickets during agent leave
- **Priority-based Assignment:** Route urgent tickets to senior agents
- **Assignment Analytics:** Ticket distribution and workload analysis

### 6.4 Customer Portal Module
**Sub-features:**
- **Self-service Portal:** Customers create and track their own tickets
- **Ticket Status Tracking:** View ticket progress in real-time
- **Knowledge Base Access:** Browse help articles and FAQs
- **Ticket History:** View past tickets and resolutions
- **Attachment Upload:** Customers upload files to tickets
- **Ticket Comments:** Customers add comments to tickets
- **Ticket Rating:** Rate support experience after resolution
- **Notification Preferences:** Customize email/SMS notifications
- **Profile Management:** Customers update their contact information
- **FAQ Section:** Frequently asked questions with answers

### 6.5 Knowledge Base Module
**Sub-features:**
- **Article Creation:** Create help articles and tutorials
- **Article Categories:** Organize articles by topic, product, category
- **Article Tags:** Tag articles for better searchability
- **Rich Text Editor:** Format articles with headings, images, videos
- **Article Versions:** Track article revisions and updates
- **Article Feedback:** Collect feedback on article helpfulness
- **Article Analytics:** View counts, helpful ratings, search terms
- **Multi-language Articles:** Articles in multiple languages
- **Article Approval:** Workflow for article publication
- **Related Articles:** Suggest related articles to readers

### 6.6 Customer Management Module
**Sub-features:**
- **Customer Database:** Maintain customer information
- **Customer Segmentation:** Group customers by criteria
- **Customer Tags:** Tag customers for quick filtering
- **Customer Interaction History:** All tickets and communications
- **Customer SLAs:** Different SLAs for different customer tiers
- **Customer Portal Access:** Control customer portal permissions
- **Customer Feedback:** Track customer satisfaction scores
- **Contract Management:** Track support contracts and entitlements
- **Warranty Tracking:** Monitor product warranties and support eligibility
- **Customer Analytics:** Ticket volume, satisfaction scores, resolution time

### 6.7 Saved Replies & Canned Responses Module
**Sub-features:**
- **Saved Replies:** Create and store common responses
- **Canned Response Categories:** Organize responses by topic
- **Quick Insert:** One-click insertion of saved replies
- **Response Templates:** Email templates with merge fields
- **Response Variables:** Dynamic content in replies
- **Response Analytics:** Most used replies, effectiveness
- **Response Permissions:** Control who can use/delete responses
- **Response Import/Export:** Share responses between teams
- **Rich Text Support:** Formatted replies with images, links
- **Response Versioning:** Track response updates over time

### 6.8 Customization Module
**Sub-features:**
- **Custom Fields:** Add fields to tickets (e.g., Shipment ID, Order Number)
- **Custom Ticket Forms:** Customize ticket creation forms
- **Custom Views:** Create custom ticket list views
- **Custom Statuses:** Define custom ticket statuses
- **Custom Priorities:** Add custom priority levels
- **Custom Fields on Portal:** Show custom fields to customers
- **Email Templates:** Customize notification email templates
- **Branding:** Customize helpdesk with company logo and colors
- **Custom Workflows:** Build custom approval and routing processes
- **Validation Rules:** Enforce data quality on tickets

### 6.9 Reporting & Analytics Module
**Sub-features:**
- **Ticket Volume Reports:** Tickets created, resolved, pending
- **Agent Performance Reports:** Tickets handled, resolution time, CSAT
- **SLA Compliance Reports:** SLA achievement rates
- **Category-wise Reports:** Ticket distribution by category
- **Customer Satisfaction Reports:** CSAT scores and trends
- **First Response Time Reports:** Average first response time
- **Resolution Time Reports:** Average time to resolution
- **Backlog Reports:** Pending and overdue tickets
- **Trend Analysis:** Ticket volume trends over time
- **Custom Reports:** Build custom helpdesk reports

### 6.10 Integration & Automation Module
**Sub-features:**
- **Email Integration:** Two-way email sync with ticket updates
- **Chat Integration:** Integrate live chat with ticket creation
- **Phone System Integration:** Integrate with phone systems (Asterisk, Twilio)
- **CRM Integration:** Link tickets to customer records in CRM
- **ERPNext Integration:** Link tickets to orders, invoices, products
- **Webhook Support:** Trigger external actions on ticket events
- **API Access:** REST APIs for custom integrations
- **Automation Rules:** Auto-close, auto-assign, auto-tag rules
- **Slack/Teams Integration:** Notify support channels
- **Social Media Integration:** Capture support requests from social media

### Platform Features (Helpdesk)
- **Unlimited Agents:** No per-agent pricing
- **Progressive Web App:** Install as mobile app, work offline
- **Multi-channel Support:** Email, chat, phone, social media
- **Multi-language Support:** Interface and knowledge base in multiple languages
- **Open Source:** 100% open source
- **Mobile App:** Native mobile app for agents
- **Real-time Updates:** Live ticket updates and notifications
- **Collaboration Tools:** Internal notes, @mentions, reactions
- **File Storage:** Upload and store attachments
- **Search & Filters:** Advanced search and filtering options

---

## 7. Lending (Loan Management System)

### 7.1 Loan Product Management Module
**Sub-features:**
- **Loan Product Creation:** Create and configure loan products
- **Interest Rate Configuration:** Fixed, floating, or compound interest rates
- **Loan Tenure Settings:** Define minimum and maximum loan durations
- **Loan Amount Ranges:** Set minimum and maximum loan amounts
- **Repayment Plans:** Configure repayment schedules (monthly, quarterly, etc.)
- **Payment Modes:** EMI, bullet payment, interest-only, etc.
- **Processing Fees:** Define loan processing fee structures
- **Prepayment Rules:** Configure prepayment penalties and conditions
- **Loan Types:** Personal loans, business loans, mortgages, vehicle loans, etc.
- **Product Templates:** Reusable loan product templates

### 7.2 Loan Operations Module
**Sub-features:**
- **Loan Application:** Capture loan applications from customers
- **Application Workflow:** Multi-stage application approval process
- **Document Collection:** Collect KYC documents, income proof, collateral documents
- **Credit Assessment:** Evaluate borrower creditworthiness
- **Loan Approval:** Approve or reject loan applications
- **Loan Disbursement:** Process loan disbursements to borrowers
- **Repayment Schedule:** Generate amortization schedules
- **Payment Collection:** Record and track loan repayments
- **Late Payment Handling:** Calculate and apply late payment fees
- **Loan Account Management:** Manage active loan accounts
- **Loan Servicing:** Handle day-to-day loan account operations
- **Loan Closure:** Process loan payoff and closure

### 7.3 Collateral & Security Module
**Sub-features:**
- **Collateral Registration:** Register collateral assets against loans
- **Collateral Valuation:** Track collateral value over time
- **Collateral Types:** Real estate, vehicles, gold, securities, etc.
- **Guarantor Management:** Track guarantors and their liability
- **Collateral Documents:** Store collateral-related documents
- **Collateral Release:** Release collateral after loan closure
- **Loan Against Securities (LAS):** Manage loans against shares, bonds, mutual funds
- **Collateral Revaluation:** Schedule and track collateral revaluation
- ** Lien Marking:** Mark liens on collateral assets
- **Collateral Analytics:** Collateral coverage ratios, risk exposure

### 7.4 Financial Accounting Module
**Sub-features:**
- **Journal Entries:** Automatic accounting entries for all loan transactions
- **General Ledger Integration:** Post to general ledger automatically
- **Interest Income Tracking:** Track interest income by loan, period
- **Fee Income Tracking:** Track processing fees, late fees, other fees
- **Principal Tracking:** Track principal outstanding and repayment
- **Loan Portfolio Reports:** Portfolio performance, NPA analysis
- **Accrual Accounting:** Recognize interest income as per accrual method
- **Provisioning:** Calculate and post loan loss provisions
- **Financial Statements:** Generate lending-specific financial reports
- **Audit Trail:** Complete transaction audit trail

### 7.5 Billing & Taxation Module
**Sub-features:**
- **Interest Calculation:** Accurate interest calculation for all loan types
- **Invoice Generation:** Generate invoices for interest, fees, penalties
- **Tax Calculation:** Calculate GST/VAT on fees and charges
- **TDS Deduction:** Deduct TDS on interest payments (if applicable)
- **Payment Reconciliation:** Reconcile payments with invoices
- **Billing Schedule:** Generate billing schedules for borrowers
- **Billing History:** Complete billing history per loan account
- **Refund Processing:** Process refunds for overpayments
- **Tax Reports:** Generate tax filing reports
- **Billing Analytics:** Billing volume, collection efficiency

### 7.6 Risk & Compliance Module
**Sub-features:**
- **Days Past Due (DPD) Tracking:** Track days since last payment
- **NPA Classification:** Classify loans as Standard, Sub-standard, Doubtful, Loss
- **Credit Risk Assessment:** Assess borrower credit risk
- **Portfolio Risk Analysis:** Analyze portfolio risk concentration
- **Regulatory Reporting:** Generate reports for central bank/regulators
- **Compliance Tracking:** Track compliance with lending regulations
- **Fraud Detection:** Identify suspicious lending patterns
- **Risk Grading:** Grade loans based on risk factors
- **Stress Testing:** Test portfolio under adverse scenarios
- **Compliance Audit:** Audit trail for regulatory compliance

### 7.7 Co-Lending & Loan Transfers Module
**Sub-features:**
- **Co-Lending Agreements:** Manage co-lending partnerships
- **Co-Lending Ratio:** Define lending split between partners
- **Loan Portfolio Transfer:** Transfer loan portfolios between institutions
- **Servicing Rights:** Track who services each loan
- **Revenue Sharing:** Calculate and distribute interest income
- **Partner Reconciliation:** Reconcile co-lending transactions
- **Loan Securitization:** Package loans for securitization
- **Partner Portals:** Access for lending partners
- **Transfer Documentation:** Manage loan transfer paperwork
- **Co-Lending Analytics:** Partner performance, portfolio distribution

### 7.8 Customer Management Module
**Sub-features:**
- **Borrower Database:** Maintain complete borrower profiles
- **KYC Management:** Store and verify KYC documents
- **Credit History:** Track borrower's credit history across loans
- **Borrower Communication:** Send statements, reminders, notifications
- **Customer Portal:** Borrowers view loan status, make payments
- **Borrower Segmentation:** Segment borrowers by loan type, risk, value
- **Contact Management:** Maintain borrower contact information
- **Document Management:** Store borrower-related documents
- **Borrower Analytics:** Loan performance by customer segment
- **Credit Bureau Integration:** Integrate with credit bureaus

### 7.9 Reporting & Analytics Module
**Sub-features:**
- **Loan Portfolio Reports:** Total loans, disbursed, outstanding
- **Disbursement Reports:** Loan disbursement by period, product, branch
- **Repayment Reports:** Collection efficiency, repayment trends
- **NPA Reports:** NPA ratios, provisioning requirements
- **Interest Income Reports:** Interest earned by period, product
- **Profitability Reports:** Loan profitability analysis
- **Product Performance:** Performance by loan product
- **Branch Performance:** Performance by branch/location
- **Delinquency Reports:** DPD analysis, delinquency trends
- **Custom Reports:** Build custom lending reports

### 7.10 Workflow & Access Control Module
**Sub-features:**
- **Approval Workflows:** Multi-level loan approval processes
- **Role-based Access Control:** Granular permissions by role
- **User Management:** Manage system users and roles
- **Audit Logs:** Track all user actions and changes
- **Maker-Checker:** Four-eyes principle for critical operations
- **Delegation Rules:** Delegate approval authority during absence
- **Workflow customization:** Configure approval hierarchies
- **Permission Templates:** Reusable permission sets
- **Activity Monitoring:** Monitor user activity and system usage
- **Compliance Controls:** Enforce regulatory access controls

### Platform Features (Lending)
- **API-first Architecture:** REST APIs for all operations
- **100% Open Source:** Full source code access
- **Scalable:** Handles high-volume lending operations
- **Customizable:** Configure workflows, fields, reports without coding
- **Multi-currency Support:** Lend in multiple currencies
- **Multi-branch Support:** Manage multiple lending locations
- **Real-time Reporting:** Live lending metrics and insights
- **Document Management:** Store and manage loan documents
- **Email Notifications:** Automated borrower communications
- **SMS Notifications:** Send SMS alerts to borrowers

---

## 8. Framework (Low-code Web Development Framework)

### 8.1 DocType (Data Model) Module
**Sub-features:**
- **DocType Definition:** Define data models as DocTypes (table + form + controller)
- **Custom Fields:** Add custom fields to any DocType
- **Field Types:** Data, Select, Link, Table, Check, Password, Currency, etc.
- **Mandatory Fields:** Mark fields as required
- **Unique Fields:** Enforce uniqueness constraints
- **Default Values:** Set default field values
- **Field Permissions:** Control field visibility and edit rights by role
- **DocType Events:** Client and server-side scripts on document events
- **Validation Rules:** Enforce data validation rules
- **DocType Import/Export:** Export and import DocType definitions

### 8.2 Form Builder Module
**Sub-features:**
- **Visual Form Designer:** Drag-and-drop form field layout
- **Form Sections:** Organize fields into sections and tabs
- **Form Layouts:** Customize form appearance and structure
- **Dependent Fields:** Show/hide fields based on other field values
- **Field Dependencies:** Conditional field rendering
- **Form Scripts:** Add client-side JavaScript to forms
- **Form Workflows:** Configure form-specific workflows
- **Form Permissions:** Control form access by role
- **Form Templates:** Reusable form templates
- **Responsive Forms:** Forms adapt to mobile and tablet

### 8.3 List View Module
**Sub-features:**
- **List View Configuration:** Configure list view columns and layout
- **List Filters:** Add filters to list views
- **List Sorting:** Configure default sorting
- **List Pagination:** Set items per page
- **List Search:** Search across list view fields
- **List Actions:** Bulk actions on list view records
- **List Export:** Export list view data to CSV/Excel
- **List View Permissions:** Control list view access
- **Custom List Views:** Create multiple list views per DocType
- **Kanban View:** Visual card-based list view

### 8.4 Report Builder Module
**Sub-features:**
- **Report Builder:** Build reports without SQL
- **Query Reports:** Write SQL queries for custom reports
- **Script Reports:** Build reports with Python/JavaScript
- **Report Charts:** Add charts to reports
- **Report Filters:** Add filters to reports
- **Report Export:** Export reports to PDF, Excel, CSV
- **Scheduled Reports:** Email reports on schedule
- **Report Permissions:** Control report access
- **Report Categories:** Organize reports by category
- **Dashboard Integration:** Add reports to dashboards

### 8.5 Workflow & State Management Module
**Sub-features:**
- **Workflow Definition:** Define multi-stage workflows
- **State Transitions:** Configure transitions between states
- **Workflow Conditions:** Conditions for state transitions
- **Workflow Permissions:** Control who can perform transitions
- **Workflow Notifications:** Notify on state changes
- **Workflow Reports:** Track workflow performance
- **Approval Workflows:** Multi-level approval processes
- **Workflow Templates:** Reusable workflow templates
- **Workflow Analytics:** Workflow cycle time, bottlenecks
- **Workflow Scripts:** Add logic to workflow transitions

### 8.6 Role & Permission Management Module
**Sub-features:**
- **Role Definition:** Create and manage user roles
- **Permission Rules:** Define permissions by role
- **Document-level Permissions:** Control access to specific documents
- **Field-level Permissions:** Control field visibility and edit rights
- **Report Permissions:** Control report access
- **User Management:** Create and manage users
- **User Impersonation:** Login as another user for troubleshooting
- **User Groups:** Group users for easier management
- **Permission Audit:** Track permission changes
- **Data Privacy:** GDPR and data privacy compliance

### 8.7 API & Integration Module
**Sub-features:**
- **REST API:** Auto-generated REST APIs for all DocTypes
- **API Authentication:** Token-based, OAuth, API key authentication
- **Webhook Support:** Trigger webhooks on document events
- **Web Services:** Consume external web services
- **API Documentation:** Auto-generated API documentation
- **Rate Limiting:** Control API request rates
- **API Versioning:** Manage API versions
- **Bulk Operations:** Bulk create, update, delete via API
- **API Filters:** Filter API responses
- **Custom API Endpoints:** Create custom API endpoints

### 8.8 Real-time & Notification Module
**Sub-features:**
- **Real-time Updates:** WebSocket-based live updates
- **Notification System:** In-app and email notifications
- **Notification Templates:** Customize notification messages
- **Notification Channels:** Email, SMS, push notifications, webhooks
- **Notification Preferences:** User-level notification settings
- **Notification Scheduling:** Schedule notifications
- **Notification History:** Track sent notifications
- **Push Notifications:** Browser and mobile push notifications
- **Notification Groups:** Group notifications by category
- **Notification Analytics:** Notification delivery and open rates

### 8.9 Background Jobs & Queues Module
**Sub-features:**
- **Background Job Queue:** Process long-running tasks in background
- **Job Scheduling:** Schedule recurring jobs
- **Job Monitoring:** Monitor job status and performance
- **Job Retry:** Automatic retry on job failure
- **Job Prioritization:** Set job priority levels
- **Job Dependencies:** Chain jobs with dependencies
- **Job Logs:** Track job execution logs
- **Queue Management:** Manage multiple job queues
- **Job Failure Handling:** Handle and report job failures
- **Performance Monitoring:** Monitor job queue performance

### 8.10 Customization & Extensibility Module
**Sub-features:**
- **Custom Apps:** Build custom Frappe apps
- **Client Scripts:** Add client-side JavaScript
- **Server Scripts:** Add server-side Python scripts
- **Custom Pages:** Create custom web pages
- **Custom Modules:** Organize DocTypes into modules
- **Hooks System:** Extend Frappe functionality via hooks
- **Override Classes:** Override Frappe classes and methods
- **Patch System:** Run database migration scripts
- **Custom Translations:** Add custom translations
- **Theme Customization:** Customize UI themes

### Platform Features (Framework)
- **Python + JavaScript:** Full-stack development with Python backend and JavaScript frontend
- **MariaDB/MySQL Database:** Robust relational database
- **Redis Caching:** In-memory caching for performance
- **Multi-tenant Support:** Single installation, multiple sites
- **Multi-company Support:** Handle multiple legal entities
- **Version Control:** Git-based version control
- **CLI Tools:** Command-line interface for development
- **Developer Mode:** Enhanced debugging and development tools
- **Auto-migration:** Automatic database schema updates
- **Open Source:** MIT licensed, community-driven

---

## 9. Builder (Visual Website Builder)

### 9.1 Visual Editor Module
**Sub-features:**
- **Drag-and-Drop Canvas:** Intuitive visual page editor
- **Block Library:** Pre-built content blocks (hero, features, testimonials, etc.)
- **Responsive Design:** Desktop, tablet, mobile breakpoints
- **Layer Management:** Manage element layers and z-index
- **Element Alignment:** Align and distribute elements
- **Copy/Paste Elements:** Duplicate elements across pages
- **Undo/Redo:** Track and revert changes
- **Real-time Preview:** See changes instantly
- **Grid System:** Grid-based layout system
- **Element Templates:** Save and reuse element combinations

### 9.2 Design System Module
**Sub-features:**
- **Design Tokens:** Centralized colors, fonts, spacing
- **Breakpoints:** Desktop (1200px), Tablet (768px), Mobile (375px)
- **Typography System:** Heading, body, caption styles
- **Color Palette:** Primary, secondary, accent colors
- **Light/Dark Mode:** Two values for every design token
- **Hover States:** Interactive hover effects without CSS
- **Focus States:** Focus styles for accessibility
- **Custom Fonts:** Upload and use custom fonts
- **Spacing System:** Consistent spacing units
- **Border & Shadow:** Border radius and shadow presets

### 9.3 Data-Driven Content Module
**Sub-features:**
- **Data Scripts:** Pull data from Frappe database
- **Database as CMS:** Use Frappe DocTypes as content source
- **Dynamic Pages:** Generate pages from database records
- **Blog Integration:** Auto-generate blog posts from Frappe Blog
- **Product Listings:** Display products from Frappe database
- **Event Listings:** Show events from Frappe Events
- **Custom Data Queries:** Write custom data scripts
- **Data Binding:** Bind page elements to data fields
- **Pagination:** Handle paginated data displays
- **Data Filtering:** Filter displayed data

### 9.4 Bob AI Assistant Module
**Sub-features:**
- **AI Page Generation:** Generate pages from natural language prompts
- **Context-Aware AI:** AI reads your site before making changes
- **Design Consistency:** AI maintains your site's design system
- **Content Generation:** AI writes copy and content
- **Layout Suggestions:** AI suggests layout improvements
- **Code Assistance:** AI helps with custom code
- **Approval Workflow:** AI requests approval for risky changes
- **Revert Changes:** Revert AI-generated changes
- **AI Learning:** AI learns from your existing content
- **External Agent Support:** Works with external coding agents (Claude, etc.)

### 9.5 Performance Optimization Module
**Sub-features:**
- **Static HTML Output:** Publish as plain HTML and CSS
- **No Framework Dependencies:** Zero JavaScript frameworks
- **Fast Load Times:** 0.8s First Contentful Paint
- **Lazy Loading:** Load images and content on demand
- **Minified Assets:** Minified CSS and HTML
- **CDN Ready:** Ready for CDN deployment
- **Lighthouse Score:** 98+ performance score
- **SEO Optimized:** Fast loading improves SEO
- **Core Web Vitals:** Optimized for Google's metrics
- **Asset Optimization:** Optimized image and font loading

### 9.6 SEO & Publishing Module
**Sub-features:**
- **Meta Tags:** Customize meta titles, descriptions, keywords
- **Open Graph Tags:** Social media sharing optimization
- **Sitemap Generation:** Auto-generate XML sitemap
- **Robots.txt:** Configure search engine crawling
- **Canonical URLs:** Set canonical page URLs
- **Structured Data:** Add schema.org markup
- **URL Management:** Customize page URLs and slugs
- **Redirects:** Set up page redirects
- **Publication Workflow:** Draft, review, publish workflow
- **Scheduled Publishing:** Schedule page publication

### 9.7 Media Management Module
**Sub-features:**
- **Image Upload:** Upload images (JPG, PNG, WebP, SVG)
- **WebP Conversion:** Auto-convert images to WebP
- **Image Optimization:** Compress and optimize images
- **Responsive Images:** Serve appropriate image sizes
- **Video Embeds:** Embed YouTube, Vimeo videos
- **Audio Embeds:** Embed audio files
- **File Manager:** Organize media files
- **Alt Text:** Add alt text for accessibility
- **Image Captions:** Add captions to images
- **Media Library:** Centralized media library

### 9.8 Figma Integration Module
**Sub-features:**
- **Figma Plugin:** Import Figma designs to Builder
- **Design Sync:** Sync updates from Figma
- **Component Mapping:** Map Figma components to Builder blocks
- **Style Extraction:** Extract colors, fonts from Figma
- **Layer Structure:** Maintain Figma layer hierarchy
- **Responsive Breakpoints:** Convert Figma frames to breakpoints
- **Asset Export:** Export Figma assets to Builder
- **Design Handoff:** Streamline Figma-to-code handoff
- **Collaboration:** Share Figma designs with team
- **Version Control:** Track Figma design versions

### 9.9 Template & Theme Module
**Sub-features:**
- **Pre-built Templates:** Ready-to-use website templates
- **Template Library:** Browse and preview templates
- **Template Customization:** Customize templates to your brand
- **Theme System:** Consistent themes across pages
- **Header Templates:** Reusable header designs
- **Footer Templates:** Reusable footer designs
- **Section Templates:** Common section patterns
- **Template Import:** Import external templates
- **Template Export:** Export and share templates
- **Custom Templates:** Create and save custom templates

### 9.10 Site Management Module
**Sub-features:**
- **Multi-site Support:** Manage multiple websites
- **Site Settings:** Configure site-wide settings
- **Custom Scripts:** Add custom JS and CSS site-wide
- **Page Scripts:** Add scripts to individual pages
- **Version History:** Track page changes and restore versions
- **Copy Across Sites:** Paste blocks between sites
- **User Management:** Manage site users and permissions
- **Analytics Integration:** Built-in page view and referrer analytics
- **Protected Pages:** Restrict pages to signed-in users
- **Custom Domains:** Connect custom domain names

### Platform Features (Builder)
- **Open Source:** MIT licensed, available on GitHub
- **Free on Frappe Cloud:** Free hosting on Frappe Cloud
- **Self-hosting Option:** Deploy on your own infrastructure
- **No-code Interface:** Build websites without coding
- **Code Access:** View and edit generated HTML/CSS
- **Export Code:** Export clean HTML and CSS
- **Collaboration:** Multi-user editing and collaboration
- **Mobile Optimized:** All sites mobile-responsive
- **Fast Publishing:** One-click publishing
- **Integration:** Works with other Frappe apps (ERPNext, HR, CRM)

---

## 10. Raven (Team Chat & Collaboration)

### 10.1 Workspaces Module
**Sub-features:**
- **Unlimited Workspaces:** Create workspaces for teams, projects, communities
- **Workspace Settings:** Configure workspace-specific settings
- **Workspace Members:** Add and manage workspace members
- **Workspace Channels:** Organize channels within workspaces
- **Workspace Switching:** Easy switching between workspaces
- **Workspace Archiving:** Archive inactive workspaces
- **Workspace Permissions:** Control workspace access
- **Workspace Notifications:** Workspace-specific notification settings
- **Workspace Branding:** Customize workspace appearance
- **Workspace Analytics:** Activity and engagement metrics

### 10.2 Channels & Messaging Module
**Sub-features:**
- **Public Channels:** Open channels visible to all workspace members
- **Private Channels:** Restricted channels for specific teams
- **Channel Topics:** Set channel descriptions and topics
- **Channel Members:** Manage channel membership
- **Threaded Conversations:** Reply in threads to keep conversations organized
- **Direct Messages (DMs):** One-on-one private messages
- **Group DMs:** Multi-person private conversations
- **Message Formatting:** Bold, italic, strikethrough, code blocks
- **Emoji Reactions:** React to messages with emojis
- **Message Editing:** Edit sent messages
- **Message Deletion:** Delete messages (visible to all)
- **Message Pinning:** Pin important messages
- **Mentions:** @mention users, channels, @here, @channel

### 10.3 File Sharing Module
**Sub-features:**
- **Drag-and-Drop Upload:** Drag files directly into chat
- **File Upload Button:** Upload files via file picker
- **File Preview:** Preview images, PDFs, documents inline
- **File Formats:** Support all common file types
- **File Size Limits:** Configurable file size limits
- **File Storage:** Centralized file storage
- **File Search:** Search files by name and content
- **File Sharing:** Share files across channels and DMs
- **File Permissions:** Control file access by role
- **File Versioning:** Track file updates over time

### 10.4 Search & History Module
**Sub-features:**
- **Global Search:** Search across all workspaces and channels
- **Channel Search:** Search within specific channels
- **Message Search:** Search message content
- **File Search:** Search by file name and content
- **User Search:** Find users by name or email
- **Search Filters:** Filter search by date, channel, user, file type
- **Search Syntax:** Advanced search operators
- **Search History:** Save and access recent searches
- **Keyboard Shortcut:** ⌘K / Ctrl+K for quick search
- **Search Results:** Highlighted search results with context

### 10.5 User Presence & Status Module
**Sub-features:**
- **Online/Offline Status:** See who's online and offline
- **Availability Status:** Set status (Available, Busy, Away, Offline)
- **Status Messages:** Add custom status message
- **Do Not Disturb:** Enable DND mode to avoid notifications
- **Typing Indicators:** See when someone is typing
- **Last Seen:** View user's last active time
- **Time Zone Display:** Show user's local time
- **Out of Office:** Set OOO status with dates
- **Status Sync:** Sync status across devices
- **Presence Notifications:** Notify when contacts come online

### 10.6 Polls & Surveys Module
**Sub-features:**
- **Quick Polls:** Create polls within conversations
- **Poll Questions:** Single or multiple choice questions
- **Poll Options:** Add multiple options to polls
- **Anonymous Voting:** Option for anonymous polls
- **Poll Results:** View real-time poll results
- **Poll Expiry:** Set poll end dates
- **Poll Notifications:** Notify when polls are created
- **Poll Analytics:** Track poll participation and results
- **Poll Templates:** Reusable poll templates
- **Survey Integration:** Link to external survey tools

### 10.7 Notification Module
**Sub-features:**
- **Desktop Notifications:** Browser notifications for new messages
- **Mobile Push Notifications:** Push notifications on mobile apps
- **Email Notifications:** Email notifications for important messages
- **Notification Settings:** Customize notification preferences
- **Mention Notifications:** Get notified when mentioned
- **Channel Notifications:** Choose channels to monitor
- **DM Notifications:** Notify on direct messages
- **Keyword Notifications:** Notify on specific keywords
- **Notification Sound:** Custom notification sounds
- **Notification History:** View past notifications

### 10.8 Integrations Module
**Sub-features:**
- **API Access:** REST APIs for custom integrations
- **Webhook Support:** Send webhooks on events
- **Frappe HR Integration:** Sync employees, departments, leave status
- **ERPNext Integration:** Receive ERPNext notifications and updates
- **Document Previews:** Preview Frappe documents in chat
- **Document Notifications:** Get notified on document changes
- **Workflow Actions:** Approve/reject workflows from chat
- **Message Actions:** Create issues from messages
- **Custom App Integration:** Extend Raven with custom apps
- **Raven in Frappe Desk:** Quick chat within Frappe Desk interface

### 10.9 Security Module
**Sub-features:**
- **Encryption at Rest:** Encrypt stored data
- **Encryption in Transit:** TLS/SSL for data transmission
- **Two-Factor Authentication (2FA):** Add 2FA for account security
- **Session Management:** Control session duration
- **Access Logs:** Track login and access activity
- **SSO Integration:** Single sign-on with identity providers
- **Password Policies:** Enforce password strength requirements
- **IP Restrictions:** Restrict access by IP address
- **Device Management:** Manage user devices and sessions
- **Security Audit:** Security event logging

### 10.10 Compliance & Data Management Module
**Sub-features:**
- **Self-hosting Option:** Run Raven on your own infrastructure
- **Data Residency:** Choose data hosting location
- **Data Retention Policies:** Configure data retention periods
- **Data Export:** Export chat history and data
- **Data Import:** Import data from other chat platforms
- **Message Deletion:** Delete messages per policy
- **User Account Deletion:** Delete user accounts with data
- **Compliance Reports:** Generate compliance reports
- **Audit Trail:** Track all system activities
- **Backup & Recovery:** Automated backups and recovery

### 10.11 Access Control & Permissions Module
**Sub-features:**
- **Organization Roles:** Set organization-wide roles and permissions
- **Workspace Roles:** Workspace-specific role definitions
- **Channel Permissions:** Control channel access and posting rights
- **User Groups:** Group users for easier permission management
- **Guest Access:** Allow guest users in specific channels
- **Admin Controls:** Administrative controls and settings
- **Permission Inheritance:** Inherit permissions from parent channels
- **Role-based Channel Access:** Restrict channels by role
- **Permission Audit:** Track permission changes
- **Compliance Controls:** Enforce access control policies

### 10.12 Frappe Cloud Support Module
**Sub-features:**
- **Managed Hosting:** Host Raven on Frappe Cloud
- **First-party Support:** Direct support from Frappe team
- **Automatic Updates:** Automated platform updates
- **Backup Management:** Automated backup and recovery
- **Monitoring & Alerts:** System monitoring and alerting
- **Performance Optimization:** Optimized hosting environment
- **Security Patches:** Timely security updates
- **Scaling:** Automatic scaling based on usage
- **SLA Guarantees:** Service level agreement support
- **Migration Support:** Help migrating to/from Frappe Cloud

### Platform Features (Raven)
- **No Per-user Pricing:** Billed by server usage, not per user
- **Unlimited Users:** No user limits
- **Open Source:** Full source code access
- **Calm Design:** Minimal, distraction-free interface
- **Mobile Apps:** Native iOS and Android apps
- **Desktop Apps:** Native desktop applications
- **Web Access:** Full web-based access
- **Multi-device Sync:** Seamless sync across devices
- **Offline Mode:** Access recent messages offline
- **Data Portability:** Export your data anytime

---

## Summary

**Total Products Inspected:** 10
- ERPNext (ERP)
- Frappe HR (HR & Payroll)
- Learning (LMS)
- Insights (BI & Analytics)
- CRM (Customer Relationship Management)
- Helpdesk (Support & Ticketing)
- Lending (Loan Management)
- Framework (Low-code Development)
- Builder (Website Builder)
- Raven (Team Chat)

**Total Modules:** 100+
**Total Sub-features:** 800+

Each product is a comprehensive, enterprise-grade application with deep functionality across multiple business domains, all built on the Frappe Framework with a consistent design philosophy of open-source, customizable, and user-friendly software.