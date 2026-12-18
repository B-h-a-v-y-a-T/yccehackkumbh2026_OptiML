# STEM Benchmark Recording Sheet (20 Utterances -> `u01.wav` .. `u20.wav`)

Record each sentence as **16 kHz, mono, 16-bit PCM WAV** into the exact target path below, then run:
```bash
python3 -m fallback_eval.audio_mixer --batch --noise fallback_eval/data/noise/classroom_noise_16k.wav --snr-db 10.0
```

| # | ID | Topic | Mix | Target Filename | Sentence to Record |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | `alg_01` | algorithms | hinglish | `fallback_eval/data/clean/u01.wav` | Dijkstra algorithm mein negative edge weights kyun nahi chalte, aur priority queue kaise help karta hai? |
| 2 | `alg_02` | algorithms | marathi-english | `fallback_eval/data/clean/u02.wav` | Dynamic programming madhe memoization ani tabulation madhla main farak kay aahe? |
| 3 | `alg_03` | algorithms | hinglish | `fallback_eval/data/clean/u03.wav` | Asymptotic notation mein big-O aur amortized analysis ke beech kya difference hota hai? |
| 4 | `alg_04` | algorithms | marathi-english | `fallback_eval/data/clean/u04.wav` | Directed acyclic graph sathi topological sort kasa kaam karto? |
| 5 | `alg_05` | algorithms | hinglish | `fallback_eval/data/clean/u05.wav` | All-pairs shortest path ke liye Floyd-Warshall aur recurrence relation kaise likhte hain? |
| 6 | `alg_06` | algorithms | marathi-english | `fallback_eval/data/clean/u06.wav` | N-Queens problem solve kartana backtracking madhe pruning kashi kartat? |
| 7 | `alg_07` | algorithms | hinglish | `fallback_eval/data/clean/u07.wav` | Autocomplete system ke liye hash map se better trie data structure kyun mana jata hai? |
| 8 | `cir_01` | circuits | marathi-english | `fallback_eval/data/clean/u08.wav` | Complex mesh analysis madhe Kirchhoff voltage law ani current law kasa apply karaycha? |
| 9 | `cir_02` | circuits | hinglish | `fallback_eval/data/clean/u09.wav` | AC circuit mein resistance aur impedance mein kya farak hota hai jab frequency badhti hai? |
| 10 | `cir_03` | circuits | marathi-english | `fallback_eval/data/clean/u10.wav` | Load resistance badaltana Thevenin equivalent circuit ani Norton theorem kadhi vapraycha? |
| 11 | `cir_04` | circuits | hinglish | `fallback_eval/data/clean/u11.wav` | Series RLC circuit mein capacitance aur inductance resonance par kaise cancel hote hain? |
| 12 | `cir_05` | circuits | marathi-english | `fallback_eval/data/clean/u12.wav` | Sinusoidal steady state madhe phasor diagram ani inductive reactance kasa calculate kartat? |
| 13 | `cir_06` | circuits | hinglish | `fallback_eval/data/clean/u13.wav` | Bridge network mein Thevenin voltage nikalte waqt dependent sources ko kaise handle karte hain? |
| 14 | `cir_07` | circuits | marathi-english | `fallback_eval/data/clean/u14.wav` | Power factor sudharnyasathi circuit madhe capacitive reactance ani impedance kashi match kartat? |
| 15 | `lin_01` | linear_algebra | hinglish | `fallback_eval/data/clean/u15.wav` | Square matrix ka eigenvalue aur eigenvector geometrically kya represent karte hain? |
| 16 | `lin_02` | linear_algebra | marathi-english | `fallback_eval/data/clean/u16.wav` | Jar matrix cha determinant zero asel tar ti matrix singular ka aste? |
| 17 | `lin_03` | linear_algebra | hinglish | `fallback_eval/data/clean/u17.wav` | Gram-Schmidt process se orthogonal vectors ko orthonormal basis mein kaise convert karte hain? |
| 18 | `lin_04` | linear_algebra | marathi-english | `fallback_eval/data/clean/u18.wav` | Multivariable calculus madhe coordinate transformation sathi Jacobian matrix ka vapartat? |
| 19 | `lin_05` | linear_algebra | hinglish | `fallback_eval/data/clean/u19.wav` | Har square matrix diagonalizable kyun nahi hota jabki symmetric matrix hota hai? |
| 20 | `lin_06` | linear_algebra | marathi-english | `fallback_eval/data/clean/u20.wav` | Dimensionality reduction madhe SVD mhanje singular value decomposition kasa upyogi padta? |
