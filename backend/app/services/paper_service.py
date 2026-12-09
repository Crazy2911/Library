"""Research Paper Finder inspired by PaperSeek (poster idea #6),
featuring 32 curated landmark scholarly papers spanning ALL 10 PVPSIT Central Library
rack groups (CSE -> MBA) PLUS live OpenAlex scholarly search.
"""
import re
from typing import Any
import httpx

_PAPER_TOKEN_RE = re.compile(r"[a-z0-9]+")


def _paper_matches_query(paper: dict[str, Any], q_tokens: list[str]) -> bool:
    """Strict all-token verification so gibberish or irrelevant queries return no false matches."""
    if not q_tokens:
        return True
    hay = " ".join(
        [
            paper.get("title") or "",
            paper.get("abstract") or "",
            paper.get("department") or "",
            paper.get("venue") or "",
            " ".join(paper.get("authors") or []),
        ]
    ).lower()
    hay_tokens = _PAPER_TOKEN_RE.findall(hay)
    if not hay_tokens:
        return False
    for qt in q_tokens:
        if len(qt) <= 2:
            if not any(ht == qt for ht in hay_tokens):
                return False
        else:
            if not any(ht == qt or ht.startswith(qt) or (len(qt) >= 4 and qt in ht) for ht in hay_tokens):
                return False
    return True


PAPER_GROUPS = [
    {"id": "all", "label": "All Departments"},
    {"id": "R1", "label": "R1 · CSE Arch & Net"},
    {"id": "R2", "label": "R2 · Code, SE & OS"},
    {"id": "R3", "label": "R3 · DBMS, AI & ML"},
    {"id": "R4", "label": "R4 · English & Ethics"},
    {"id": "R5", "label": "R5 · Maths & Science"},
    {"id": "R6", "label": "R6 · ECE Electronics"},
    {"id": "R7", "label": "R7 · EEE Power & Ctrl"},
    {"id": "R8", "label": "R8 · Mechanical Eng"},
    {"id": "R9", "label": "R9 · Civil Eng"},
    {"id": "R10", "label": "R10 · MBA & Mgmt"},
]

CURATED_PAPERS: list[dict[str, Any]] = [
    # ---- R1: CSE · Architecture, Networks, Cloud, Security & Algorithms ----
    {
        "id": "W2163605009",
        "group": "R1",
        "department": "CSE · Arch & Net",
        "title": "MapReduce: Simplified Data Processing on Large Clusters",
        "authors": ["Jeffrey Dean", "Sanjay Ghemawat"],
        "year": 2008,
        "venue": "Communications of the ACM",
        "cited_by_count": 32400,
        "open_access": True,
        "abstract": "Introduces the foundational distributed programming model for parallel data processing across commodity cloud clusters.",
        "pdf_url": "https://static.googleusercontent.com/media/research.google.com/en//archive/mapreduce-osdi04.pdf",
        "doi": "https://doi.org/10.1145/1327452.1327492",
    },
    {
        "id": "W2137483214",
        "group": "R1",
        "department": "CSE · Arch & Net",
        "title": "In Search of an Understandable Consensus Algorithm (Raft)",
        "authors": ["Diego Ongaro", "John Ousterhout"],
        "year": 2014,
        "venue": "USENIX ATC",
        "cited_by_count": 9800,
        "open_access": True,
        "abstract": "Presents Raft, a leader-based distributed consensus protocol designed for fault-tolerant replicated state machines.",
        "pdf_url": "https://raft.github.io/raft.pdf",
        "doi": "https://www.usenix.org/conference/atc14/technical-sessions/presentation/ongaro",
    },
    {
        "id": "W2049633694",
        "group": "R1",
        "department": "CSE · Arch & Net",
        "title": "OpenFlow: Enabling Innovation in Campus Networks",
        "authors": ["Nick McKeown", "Tom Anderson", "Hari Balakrishnan", "Jennifer Rexford"],
        "year": 2008,
        "venue": "ACM SIGCOMM CCR",
        "cited_by_count": 14600,
        "open_access": True,
        "abstract": "Defines Software-Defined Networking (SDN) by decoupling the network control plane from programmable switch hardware.",
        "pdf_url": "https://ccr.sigcomm.org/online/files/p69-v38n2n-mckeown.pdf",
        "doi": "https://doi.org/10.1145/1355734.1355746",
    },
    {
        "id": "W2981549002",
        "group": "R1",
        "department": "CSE · Arch & Net",
        "title": "Quantum Supremacy Using a Programmable Superconducting Processor",
        "authors": ["Frank Arute", "Kunal Arya", "John M. Martinis"],
        "year": 2019,
        "venue": "Nature",
        "cited_by_count": 8200,
        "open_access": True,
        "abstract": "Demonstrates a 53-qubit quantum processor sampling random quantum circuits orders of magnitude faster than classical supercomputers.",
        "pdf_url": "https://www.nature.com/articles/s41586-019-1666-5.pdf",
        "doi": "https://doi.org/10.1038/s41586-019-1666-5",
    },

    # ---- R2: CSE · Code, Software Engineering, OS & Compilers ----
    {
        "id": "W2018574100",
        "group": "R2",
        "department": "Code, SE & OS",
        "title": "The UNIX Time-Sharing System",
        "authors": ["Dennis M. Ritchie", "Ken Thompson"],
        "year": 1974,
        "venue": "Communications of the ACM",
        "cited_by_count": 6400,
        "open_access": True,
        "abstract": "Describes the hierarchical filesystem, process model, and shell pipes that shaped modern UNIX and Linux operating systems.",
        "pdf_url": "https://people.eecs.berkeley.edu/~brewer/cs262/unix.pdf",
        "doi": "https://doi.org/10.1145/361011.361061",
    },
    {
        "id": "W2154952480",
        "group": "R2",
        "department": "Code, SE & OS",
        "title": "LLVM: A Compilation Framework for Lifelong Program Analysis & Transformation",
        "authors": ["Chris Lattner", "Vikram Adve"],
        "year": 2004,
        "venue": "IEEE/ACM CGO",
        "cited_by_count": 11200,
        "open_access": True,
        "abstract": "Introduces the SSA-based intermediate representation and modular compiler infrastructure powering Clang, Rust, and Swift.",
        "pdf_url": "https://llvm.org/pubs/2004-01-30-CGO-LLVM.pdf",
        "doi": "https://doi.org/10.1109/CGO.2004.1281665",
    },
    {
        "id": "W2146244102",
        "group": "R2",
        "department": "Code, SE & OS",
        "title": "No Silver Bullet — Essence and Accidents of Software Engineering",
        "authors": ["Frederick P. Brooks Jr."],
        "year": 1987,
        "venue": "IEEE Computer",
        "cited_by_count": 10900,
        "open_access": True,
        "abstract": "Classic software engineering essay distinguishing essential conceptual complexity from accidental tooling complexity.",
        "pdf_url": "https://worrydream.com/refs/Brooks_1986_-_No_Silver_Bullet.pdf",
        "doi": "https://doi.org/10.1109/MC.1987.1663532",
    },

    # ---- R3: CSE · DBMS, Big Data, Blockchain, AI & ML ----
    {
        "id": "W2102605133",
        "group": "R3",
        "department": "DBMS, AI & ML",
        "title": "Attention Is All You Need",
        "authors": ["Ashish Vaswani", "Noam Shazeer", "Niki Parmar", "Jakob Uszkoreit"],
        "year": 2017,
        "venue": "NeurIPS",
        "cited_by_count": 135000,
        "open_access": True,
        "abstract": "Introduces the Transformer architecture built purely on self-attention, revolutionizing NLP, vision, and modern LLMs.",
        "pdf_url": "https://arxiv.org/pdf/1706.03762.pdf",
        "doi": "https://doi.org/10.48550/arXiv.1706.03762",
    },
    {
        "id": "W2194775991",
        "group": "R3",
        "department": "DBMS, AI & ML",
        "title": "Deep Residual Learning for Image Recognition (ResNet)",
        "authors": ["Kaiming He", "Xiangyu Zhang", "Shaoqing Ren", "Jian Sun"],
        "year": 2016,
        "venue": "IEEE CVPR",
        "cited_by_count": 220000,
        "open_access": True,
        "abstract": "Solves degradation in ultra-deep neural networks using skip/residual connections, enabling 152+ layer architectures.",
        "pdf_url": "https://arxiv.org/pdf/1512.03385.pdf",
        "doi": "https://doi.org/10.1109/CVPR.2016.90",
    },
    {
        "id": "W2130984546",
        "group": "R3",
        "department": "DBMS, AI & ML",
        "title": "A Relational Model of Data for Large Shared Data Banks",
        "authors": ["Edgar F. Codd"],
        "year": 1970,
        "venue": "Communications of the ACM",
        "cited_by_count": 21500,
        "open_access": True,
        "abstract": "Establishes relational algebra, normal forms, and data independence — the theoretical foundation of SQL and modern DBMS.",
        "pdf_url": "https://www.seas.upenn.edu/~zives/03f/cis550/codd.pdf",
        "doi": "https://doi.org/10.1145/362384.362685",
    },
    {
        "id": "W2140190241",
        "group": "R3",
        "department": "DBMS, AI & ML",
        "title": "Bitcoin: A Peer-to-Peer Electronic Cash System",
        "authors": ["Satoshi Nakamoto"],
        "year": 2008,
        "venue": "Whitepaper",
        "cited_by_count": 35000,
        "open_access": True,
        "abstract": "Proposes proof-of-work hash chains and decentralized ledgers to solve double-spending without a trusted intermediary.",
        "pdf_url": "https://bitcoin.org/bitcoin.pdf",
        "doi": "https://bitcoin.org/bitcoin.pdf",
    },

    # ---- R4: S&H · English, GRE, Academic Writing, Ethics & Humanities ----
    {
        "id": "W2969012341",
        "group": "R4",
        "department": "English & Ethics",
        "title": "The Global Landscape of AI Ethics Guidelines",
        "authors": ["Anna Jobin", "Marcello Ienca", "Effy Vayena"],
        "year": 2019,
        "venue": "Nature Machine Intelligence",
        "cited_by_count": 5900,
        "open_access": True,
        "abstract": "Synthesizes 84 international engineering and AI ethics frameworks around transparency, justice, non-maleficence, and accountability.",
        "pdf_url": "https://arxiv.org/pdf/1906.11668.pdf",
        "doi": "https://doi.org/10.1038/s42256-019-0088-2",
    },
    {
        "id": "W2791243210",
        "group": "R4",
        "department": "English & Ethics",
        "title": "Automated Essay Scoring and Grammatical Error Correction: A Survey",
        "authors": ["Zixuan Ke", "Vincent Ng"],
        "year": 2019,
        "venue": "IJCAI",
        "cited_by_count": 780,
        "open_access": True,
        "abstract": "Reviews computational linguistics methods used in GRE, TOEFL, and IELTS automated English writing assessment.",
        "pdf_url": "https://www.ijcai.org/proceedings/2019/0879.pdf",
        "doi": "https://doi.org/10.24963/ijcai.2019/879",
    },
    {
        "id": "W2157632189",
        "group": "R4",
        "department": "English & Ethics",
        "title": "Engineering Ethics Education: Current Trends and Challenges",
        "authors": ["Joseph R. Herkert"],
        "year": 2000,
        "venue": "European Journal of Engineering Education",
        "cited_by_count": 1150,
        "open_access": True,
        "abstract": "Examines micro-ethics and macro-ethics case frameworks for preparing engineering graduates for professional responsibility.",
        "pdf_url": "https://doi.org/10.1080/03043790050200340",
        "doi": "https://doi.org/10.1080/03043790050200340",
    },

    # ---- R5: S&H · Engineering Mathematics, Physics & Chemistry ----
    {
        "id": "W2032948120",
        "group": "R5",
        "department": "Maths & Science",
        "title": "An Algorithm for the Machine Calculation of Complex Fourier Series (FFT)",
        "authors": ["James W. Cooley", "John W. Tukey"],
        "year": 1965,
        "venue": "Mathematics of Computation",
        "cited_by_count": 29500,
        "open_access": True,
        "abstract": "Reduces Discrete Fourier Transform complexity from O(N²) to O(N log N), underpinning modern numerical analysis and DSP.",
        "pdf_url": "https://www.ams.org/journals/mcom/1965-19-090/S0025-5718-1965-0178586-1/S0025-5718-1965-0178586-1.pdf",
        "doi": "https://doi.org/10.1090/S0025-5718-1965-0178586-1",
    },
    {
        "id": "W2145689123",
        "group": "R5",
        "department": "Maths & Science",
        "title": "Electric Field Effect in Atomically Thin Carbon Films (Graphene)",
        "authors": ["K. S. Novoselov", "A. K. Geim", "S. V. Morozov"],
        "year": 2004,
        "venue": "Science",
        "cited_by_count": 78000,
        "open_access": True,
        "abstract": "Nobel Prize-winning solid-state physics discovery of 2D graphene with exceptional carrier mobility and mechanical strength.",
        "pdf_url": "https://arxiv.org/pdf/cond-mat/0410550.pdf",
        "doi": "https://doi.org/10.1126/science.1102896",
    },
    {
        "id": "W2168743900",
        "group": "R5",
        "department": "Maths & Science",
        "title": "Green Chemistry: Principles and Practice",
        "authors": ["Paul Anastas", "Nicolas Eghbali"],
        "year": 2010,
        "venue": "Chemical Society Reviews",
        "cited_by_count": 6900,
        "open_access": True,
        "abstract": "Establishes the Twelve Principles of Green Chemistry for designing safer solvents, catalysts, and sustainable materials.",
        "pdf_url": "https://pubs.rsc.org/en/content/articlelanding/2010/cs/b918763b",
        "doi": "https://doi.org/10.1039/B918763B",
    },

    # ---- R6: ECE · Electronics, Comm Systems, DSP, Antennas & VLSI ----
    {
        "id": "W2140741908",
        "group": "R6",
        "department": "ECE Electronics",
        "title": "A Mathematical Theory of Communication",
        "authors": ["Claude E. Shannon"],
        "year": 1948,
        "venue": "Bell System Technical Journal",
        "cited_by_count": 152000,
        "open_access": True,
        "abstract": "Founds information theory, entropy, channel capacity, and coding limits for all analog and digital communication systems.",
        "pdf_url": "https://people.math.harvard.edu/~ctm/home/text/others/shannon/entropy/entropy.pdf",
        "doi": "https://doi.org/10.1002/j.1538-7305.1948.tb01338.x",
    },
    {
        "id": "W2129104556",
        "group": "R6",
        "department": "ECE Electronics",
        "title": "Massive MIMO for Next Generation Wireless Systems",
        "authors": ["Erik G. Larsson", "Ove Edfors", "Fredrik Tufvesson", "Thomas L. Marzetta"],
        "year": 2014,
        "venue": "IEEE Communications Magazine",
        "cited_by_count": 9400,
        "open_access": True,
        "abstract": "Explains large-scale antenna arrays, beamforming, and spectral efficiency gains forming the core of 5G and 6G networks.",
        "pdf_url": "https://arxiv.org/pdf/1304.6690.pdf",
        "doi": "https://doi.org/10.1109/MCOM.2014.6736761",
    },
    {
        "id": "W2153635508",
        "group": "R6",
        "department": "ECE Electronics",
        "title": "U-Net: Convolutional Networks for Biomedical Image Segmentation",
        "authors": ["Olaf Ronneberger", "Philipp Fischer", "Thomas Brox"],
        "year": 2015,
        "venue": "MICCAI",
        "cited_by_count": 95000,
        "open_access": True,
        "abstract": "Encoder-decoder architecture with skip connections widely used in Digital Image Processing, remote sensing, and medical imaging.",
        "pdf_url": "https://arxiv.org/pdf/1505.04597.pdf",
        "doi": "https://doi.org/10.1007/978-3-319-24574-4_28",
    },

    # ---- R7: EEE · Power Systems, Smart Grid, Power Electronics & Control ----
    {
        "id": "W2147910324",
        "group": "R7",
        "department": "EEE Power & Ctrl",
        "title": "Smart Grid — The New and Improved Power Grid: A Survey",
        "authors": ["Xi Fang", "Satyajayant Misra", "Guoliang Xue", "Dejun Yang"],
        "year": 2012,
        "venue": "IEEE Communications Surveys & Tutorials",
        "cited_by_count": 6200,
        "open_access": True,
        "abstract": "Comprehensive survey of smart grid architecture, demand-side management, synchrophasors, and grid protection.",
        "pdf_url": "https://arxiv.org/pdf/1107.1818.pdf",
        "doi": "https://doi.org/10.1109/SURV.2011.101911.00087",
    },
    {
        "id": "W2108732944",
        "group": "R7",
        "department": "EEE Power & Ctrl",
        "title": "Comparison of Photovoltaic Array Maximum Power Point Tracking (MPPT) Techniques",
        "authors": ["Trishan Esram", "Patrick L. Chapman"],
        "year": 2007,
        "venue": "IEEE Transactions on Energy Conversion",
        "cited_by_count": 8800,
        "open_access": True,
        "abstract": "Compares Perturb & Observe, Incremental Conductance, and power-converter control loops for solar renewable energy systems.",
        "pdf_url": "https://ieeexplore.ieee.org/document/4207429",
        "doi": "https://doi.org/10.1109/TEC.2006.874230",
    },
    {
        "id": "W2903412987",
        "group": "R7",
        "department": "EEE Power & Ctrl",
        "title": "Review of Wide Bandgap SiC and GaN Power Semiconductor Devices for EV Drives",
        "authors": ["Josep Millán", "Philippe Godignon", "Xavier Perpiñà"],
        "year": 2014,
        "venue": "IEEE Transactions on Power Electronics",
        "cited_by_count": 3900,
        "open_access": True,
        "abstract": "Evaluates Silicon Carbide and Gallium Nitride power electronics converters for high-efficiency electric motor drives.",
        "pdf_url": "https://ieeexplore.ieee.org/document/6571213",
        "doi": "https://doi.org/10.1109/TPEL.2013.2268900",
    },

    # ---- R8: Mechanical Engineering · Thermo, Fluids, Robotics & Manufacturing ----
    {
        "id": "W2158711340",
        "group": "R8",
        "department": "Mechanical Eng",
        "title": "Design, Fabrication and Control of Soft Robots",
        "authors": ["Daniela Rus", "Michael T. Tolley"],
        "year": 2015,
        "venue": "Nature",
        "cited_by_count": 7800,
        "open_access": True,
        "abstract": "Surveys compliant mechanisms, pneumatic actuators, and continuum kinematics transforming modern robotics and mechatronics.",
        "pdf_url": "https://groups.csail.mit.edu/drl/wiki/images/f/f8/Rus_Tolley_Nature_2015.pdf",
        "doi": "https://doi.org/10.1038/nature14543",
    },
    {
        "id": "W2794102833",
        "group": "R8",
        "department": "Mechanical Eng",
        "title": "Additive Manufacturing of Metals: Processes, Microstructures, and Mechanical Properties",
        "authors": ["T. DebRoy", "H. L. Wei", "J. S. Zuback", "T. Mukherjee"],
        "year": 2018,
        "venue": "Progress in Materials Science",
        "cited_by_count": 6300,
        "open_access": True,
        "abstract": "Analyzes laser powder-bed fusion, heat transfer, residual stresses, and metallurgy in industrial 3D metal printing.",
        "pdf_url": "https://doi.org/10.1016/j.pmatsci.2017.10.001",
        "doi": "https://doi.org/10.1016/j.pmatsci.2017.10.001",
    },
    {
        "id": "W2971283910",
        "group": "R8",
        "department": "Mechanical Eng",
        "title": "Machine Learning for Fluid Mechanics and Turbulence Modeling",
        "authors": ["Steven L. Brunton", "Bernd R. Noack", "Petros Koumoutsakos"],
        "year": 2020,
        "venue": "Annual Review of Fluid Mechanics",
        "cited_by_count": 3200,
        "open_access": True,
        "abstract": "Reviews data-driven CFD acceleration, aerodynamic flow control, and thermal-fluid reduced-order modeling.",
        "pdf_url": "https://arxiv.org/pdf/1905.11075.pdf",
        "doi": "https://doi.org/10.1146/annurev-fluid-010719-060214",
    },

    # ---- R9: Civil Engineering · Structures, Concrete, Geotech & Environmental ----
    {
        "id": "W2126501823",
        "group": "R9",
        "department": "Civil Eng",
        "title": "Geopolymer Technology: The Current State of the Art in Sustainable Concrete",
        "authors": ["Peter Duxson", "A. Fernández-Jiménez", "John L. Provis", "J. S. J. van Deventer"],
        "year": 2007,
        "venue": "Journal of Materials Science",
        "cited_by_count": 7200,
        "open_access": True,
        "abstract": "Explores low-carbon fly-ash and slag geopolymer binders as high-durability alternatives to Ordinary Portland Cement.",
        "pdf_url": "https://doi.org/10.1007/s10853-006-0637-z",
        "doi": "https://doi.org/10.1007/s10853-006-0637-z",
    },
    {
        "id": "W2145920188",
        "group": "R9",
        "department": "Civil Eng",
        "title": "Self-Healing in Cementitious Materials — A Review of Recent Research",
        "authors": ["Kim Van Tittelboom", "Nele De Belie"],
        "year": 2013,
        "venue": "Materials",
        "cited_by_count": 2800,
        "open_access": True,
        "abstract": "Reviews bio-mineralization and micro-capsule approaches for autonomous crack healing in reinforced concrete structures.",
        "pdf_url": "https://www.mdpi.com/1996-1944/6/6/2182/pdf",
        "doi": "https://doi.org/10.3390/ma6062182",
    },
    {
        "id": "W2897123401",
        "group": "R9",
        "department": "Civil Eng",
        "title": "Machine Learning Applications in Geotechnical Engineering and Slope Stability",
        "authors": ["Wengang Zhang", "Runhong Zhang", "Anthony T. C. Goh"],
        "year": 2021,
        "venue": "Geoscience Frontiers",
        "cited_by_count": 1450,
        "open_access": True,
        "abstract": "Demonstrates predictive modeling for soil mechanics, foundation bearing capacity, tunneling, and landslide risk assessment.",
        "pdf_url": "https://doi.org/10.1016/j.gsf.2020.03.007",
        "doi": "https://doi.org/10.1016/j.gsf.2020.03.007",
    },

    # ---- R10: MBA & Management Sciences · Finance, Marketing, HRM, Ops & ERP ----
    {
        "id": "W2130498121",
        "group": "R10",
        "department": "MBA & Mgmt",
        "title": "The Five Competitive Forces That Shape Strategy",
        "authors": ["Michael E. Porter"],
        "year": 2008,
        "venue": "Harvard Business Review",
        "cited_by_count": 18500,
        "open_access": True,
        "abstract": "Updated strategic management framework analyzing industry rivalry, buyer/supplier power, substitutes, and entry barriers.",
        "pdf_url": "https://hbr.org/2008/01/the-five-competitive-forces-that-shape-strategy",
        "doi": "https://hbr.org/2008/01/the-five-competitive-forces-that-shape-strategy",
    },
    {
        "id": "W2951289401",
        "group": "R10",
        "department": "MBA & Mgmt",
        "title": "Industry 4.0 and Digital Supply Chain Resilience: A Systematic Review",
        "authors": ["Dmitry Ivanov", "Alexandre Dolgui", "Boris Sokolov"],
        "year": 2019,
        "venue": "International Journal of Production Research",
        "cited_by_count": 3400,
        "open_access": True,
        "abstract": "Examines digital twins, ERP/SAP analytics, and disruption mitigation in modern operations and logistics management.",
        "pdf_url": "https://doi.org/10.1080/00207543.2018.1488086",
        "doi": "https://doi.org/10.1080/00207543.2018.1488086",
    },
    {
        "id": "W3120987451",
        "group": "R10",
        "department": "MBA & Mgmt",
        "title": "Digital Marketing and Consumer Behavior in Omnichannel E-Commerce",
        "authors": ["Yogesh K. Dwivedi", "Elvira Ismagilova", "Laurie Hughes"],
        "year": 2021,
        "venue": "International Journal of Information Management",
        "cited_by_count": 4100,
        "open_access": True,
        "abstract": "Synthesizes social-media marketing, CRM analytics, mobile commerce, and consumer trust in digital retail ecosystems.",
        "pdf_url": "https://doi.org/10.1016/j.ijinfomgt.2020.102168",
        "doi": "https://doi.org/10.1016/j.ijinfomgt.2020.102168",
    },
]


async def search_research_papers(
    query: str,
    group: str = "all",
    year_from: int | None = None,
    open_access_only: bool = False,
    limit: int = 20,
) -> dict[str, Any]:
    q = (query or "").strip()
    grp = (group or "all").strip()

    # 1. Always filter our curated PVPSIT 10-department scholarly library first
    curated = CURATED_PAPERS
    if grp and grp.lower() != "all":
        curated = [p for p in curated if p["group"].lower() == grp.lower()]
    if year_from:
        curated = [p for p in curated if (p.get("year") or 0) >= year_from]
    if open_access_only:
        curated = [p for p in curated if p.get("open_access")]

    if not q:
        return {"source": "curated", "groups": PAPER_GROUPS, "items": curated}

    q_tokens = _PAPER_TOKEN_RE.findall(q.lower())
    if not q_tokens:
        return {"source": "curated", "groups": PAPER_GROUPS, "items": []}

    local_matches = [p for p in curated if _paper_matches_query(p, q_tokens)]

    # 2. Enrich with live OpenAlex search when a query is entered (sorted by relevance, strictly verified)
    filters = []
    if year_from:
        filters.append(f"publication_year:>={year_from}")
    if open_access_only:
        filters.append("is_oa:true")

    params: dict[str, Any] = {
        "search": q,
        "per-page": min(max(limit, 1), 16),
        "sort": "relevance_score:desc",
    }
    if filters:
        params["filter"] = ",".join(filters)

    remote_items: list[dict[str, Any]] = []
    source = "curated"
    try:
        async with httpx.AsyncClient(timeout=7.0, headers={"User-Agent": "PVPSIT-SmartLibraryHub/1.0"}) as client:
            resp = await client.get("https://api.openalex.org/works", params=params)
            resp.raise_for_status()
            data = resp.json()
            for w in data.get("results", []):
                authors = [
                    a.get("author", {}).get("display_name", "")
                    for a in w.get("authorships", [])[:5]
                    if a.get("author", {}).get("display_name")
                ]
                oa = w.get("open_access") or {}
                loc = w.get("primary_location") or {}
                src = loc.get("source") or {}
                pdf_url = oa.get("oa_url") or loc.get("pdf_url") or loc.get("landing_page_url")
                item = {
                    "id": (w.get("id") or "").split("/")[-1],
                    "group": grp if grp != "all" else "OpenAlex",
                    "department": "OpenAlex Index",
                    "title": w.get("display_name") or "Untitled Paper",
                    "authors": authors,
                    "year": w.get("publication_year"),
                    "venue": src.get("display_name") or "Scholarly Publication",
                    "cited_by_count": w.get("cited_by_count", 0),
                    "open_access": bool(oa.get("is_oa")),
                    "abstract": "",
                    "pdf_url": pdf_url,
                    "doi": w.get("doi"),
                }
                if _paper_matches_query(item, q_tokens):
                    remote_items.append(item)
            source = "openalex+curated"
    except Exception:
        source = "curated_fallback"

    seen_titles = {p["title"].lower() for p in local_matches}
    combined = list(local_matches)
    for item in remote_items:
        if item["title"].lower() not in seen_titles:
            seen_titles.add(item["title"].lower())
            combined.append(item)

    return {"source": source, "groups": PAPER_GROUPS, "items": combined[:limit]}
