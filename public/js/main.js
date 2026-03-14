document.addEventListener('DOMContentLoaded', async () => {
    // --- UI Navigation Logic ---
    const navLinks = {
        landing: document.getElementById('nav-landing'),
        portal: document.getElementById('nav-portal'),
        dashboard: document.getElementById('nav-dashboard')
    };

    const sections = {
        landing: document.getElementById('landing-page'),
        portal: document.getElementById('student-portal'),
        dashboard: document.getElementById('teacher-dashboard')
    };

    const activateSection = (key) => {
        Object.values(navLinks).forEach(link => link.classList.remove('active'));
        Object.values(sections).forEach(sec => {
            sec.classList.remove('active');
            sec.classList.add('hidden');
        });

        navLinks[key].classList.add('active');

        // Teacher dashboard password check
        if (key === 'dashboard') {
            document.getElementById('password-modal').classList.remove('hidden');
        } else {
            sections[key].classList.remove('hidden');
            sections[key].classList.add('active');
        }

        // Trigger specific logic based on view
        if (key === 'portal') initPortal();
    };

    // Dashboard Password Logic
    const dashPassInput = document.getElementById('dashboard-password');
    const btnSubmitPass = document.getElementById('btn-submit-password');
    const btnCancelPass = document.getElementById('btn-cancel-password');
    const passError = document.getElementById('password-error');
    
    const verifyPassword = () => {
        if (dashPassInput.value === 'miniproject') {
            document.getElementById('password-modal').classList.add('hidden');
            passError.style.display = 'none';
            dashPassInput.value = '';
            
            // Show dashboard
            sections.dashboard.classList.remove('hidden');
            sections.dashboard.classList.add('active');
            loadDashboard();
        } else {
            passError.style.display = 'block';
        }
    };

    btnSubmitPass.addEventListener('click', verifyPassword);
    dashPassInput.addEventListener('keypress', (e) => { if (e.key === 'Enter') verifyPassword(); });

    btnCancelPass.addEventListener('click', () => {
        document.getElementById('password-modal').classList.add('hidden');
        dashPassInput.value = '';
        passError.style.display = 'none';
        activateSection('landing'); // Redirect back to landing
    });

    document.getElementById('btn-get-started').addEventListener('click', () => activateSection('portal'));
    
    Object.keys(navLinks).forEach(key => {
        navLinks[key].addEventListener('click', (e) => {
            e.preventDefault();
            activateSection(key);
        });
    });

    // --- Face Recognition Logic (Student Portal) ---
    const video = document.getElementById('videoElement');
    const canvas = document.getElementById('overlayCanvas');
    const loadingOverlay = document.getElementById('camera-loading');
    const btnRegister = document.getElementById('btn-register');
    const regStatus = document.getElementById('reg-status');
    const studentListContainer = document.getElementById('student-list-container');
    
    let modelsLoaded = false;
    let registeredStudents = [];
    let faceMatcher = null;
    let recognitionInterval = null;
    const API_BASE = 'http://localhost:3000/api';

    // Track recently marked students to prevent spam
    const recentlyMarked = new Set();

    async function loadModels() {
        if (modelsLoaded) return;
        const MODEL_URL = 'https://justadudewhohacks.github.io/face-api.js/models';
        try {
            await Promise.all([
                faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_URL),
                faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
                faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL)
            ]);
            modelsLoaded = true;
            console.log('Face API models loaded');
        } catch (err) {
            console.error('Error loading models', err);
            alert('Failed to load Face API models. Check console.');
        }
    }

    async function startCamera() {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: true });
            video.srcObject = stream;
        } catch (err) {
            console.error('Error accessing camera', err);
            alert('Camera access denied or no camera found.');
        }
    }

    async function fetchRegisteredStudents() {
        try {
            const res = await fetch(`${API_BASE}/students`);
            const data = await res.json();
            registeredStudents = data;
            
            // Rebuild face matcher
            if (registeredStudents.length > 0) {
                const labeledDescriptors = registeredStudents.map(student => {
                    const descArray = new Float32Array(JSON.parse(student.descriptor_json));
                    return new faceapi.LabeledFaceDescriptors(student.id.toString(), [descArray]);
                });
                faceMatcher = new faceapi.FaceMatcher(labeledDescriptors, 0.6);
            } else {
                faceMatcher = null;
            }

            renderStudentList();
        } catch (err) {
            console.error('Failed to fetch students', err);
        }
    }

    function renderStudentList() {
        studentListContainer.innerHTML = '';
        if (registeredStudents.length === 0) {
            studentListContainer.innerHTML = '<p style="color:var(--text-secondary);font-size:0.9rem;">No students registered yet.</p>';
            return;
        }
        registeredStudents.forEach(student => {
            const div = document.createElement('div');
            div.className = 'student-card';
            div.innerHTML = `
                <div>
                    <strong>${student.name}</strong>
                    <div style="font-size:0.8rem; color:var(--text-secondary)">Roll: ${student.roll_number}</div>
                </div>
            `;
            studentListContainer.appendChild(div);
        });
    }

    async function initPortal() {
        if (!modelsLoaded) {
            await loadModels();
        }
        await fetchRegisteredStudents();
        await startCamera();
        btnRegister.disabled = false;
        loadingOverlay.style.display = 'none';
    }

    // Video Play Event -> Start Recognition Loop
    video.addEventListener('play', () => {
        const displaySize = { width: video.videoWidth, height: video.videoHeight };
        faceapi.matchDimensions(canvas, displaySize);

        if (recognitionInterval) clearInterval(recognitionInterval);

        recognitionInterval = setInterval(async () => {
            if (!modelsLoaded) return;
            const detections = await faceapi.detectAllFaces(video).withFaceLandmarks().withFaceDescriptors();
            const resizedDetections = faceapi.resizeResults(detections, displaySize);
            
            canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);

            resizedDetections.forEach(detection => {
                const box = detection.detection.box;
                let label = 'Unknown';
                let color = '#ff0055'; // Red for unknown

                if (faceMatcher) {
                    const bestMatch = faceMatcher.findBestMatch(detection.descriptor);
                    if (bestMatch.label !== 'unknown') {
                        const studentDetails = registeredStudents.find(s => s.id.toString() === bestMatch.label);
                        if (studentDetails) {
                            label = studentDetails.name;
                            color = '#00f0ff'; // Neon blue for known
                            markAttendance(studentDetails.id);
                        }
                    }
                }

                // Draw Box
                const drawBox = new faceapi.draw.DrawBox(box, { label, boxColor: color });
                drawBox.draw(canvas);
            });
        }, 500); // 2 FPS check is enough
    });

    // Handle Registration
    document.getElementById('registration-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('studentName').value;
        const roll = document.getElementById('rollNumber').value;

        btnRegister.disabled = true;
        btnRegister.innerText = 'Capturing...';
        regStatus.className = 'status-msg';
        regStatus.innerText = '';

        try {
            // Need a face to register
            const detection = await faceapi.detectSingleFace(video).withFaceLandmarks().withFaceDescriptor();
            
            if (!detection) {
                regStatus.innerText = 'Error: No face detected. Please face the camera directly.';
                regStatus.className = 'status-msg error';
                btnRegister.disabled = false;
                btnRegister.innerText = 'Register Face & Save';
                return;
            }

            const descriptorStr = JSON.stringify(Array.from(detection.descriptor));

            // Save to Backend
            const res = await fetch(`${API_BASE}/students/register`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, roll_number: roll, descriptor_json: descriptorStr })
            });

            const data = await res.json();
            
            if (!res.ok) throw new Error(data.error || 'Server error');

            regStatus.innerText = 'Registration Successful!';
            regStatus.className = 'status-msg success';
            document.getElementById('registration-form').reset();
            
            // Refresh data
            await fetchRegisteredStudents();
            
        } catch (err) {
            regStatus.innerText = err.message;
            regStatus.className = 'status-msg error';
        }

        btnRegister.disabled = false;
        btnRegister.innerText = 'Register Face & Save';
    });

    // Attendance Logic
    async function markAttendance(studentId) {
        if (recentlyMarked.has(studentId)) return;
        
        // Temporarily block to prevent multiple calls
        recentlyMarked.add(studentId);
        
        try {
            const res = await fetch(`${API_BASE}/attendance`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ student_id: studentId })
            });
            const data = await res.json();
            if (res.ok && data.message.includes('successfully')) {
                // Show a quick tooltip/toast (optional enhancement)
                console.log(`Attendance marked for ID: ${studentId} during Period ${data.period}. Status: ${data.status}`);
            } else {
                console.log(`Debug: ${data.message}`);
            }
        } catch (err) {
            console.error('Failed to mark attendance', err);
        }

        // Allow marking again after 30 seconds
        setTimeout(() => recentlyMarked.delete(studentId), 30000);
    }

    // --- Teacher Dashboard Logic ---
    const attendanceTbody = document.getElementById('attendance-tbody');
    const statTotal = document.getElementById('stat-total');
    const statPresent = document.getElementById('stat-present');
    const periodFiltersContainer = document.getElementById('period-filters');
    
    let attendanceData = [];
    let currentPeriodFilter = 'all';

    async function loadDashboard() {
        try {
            // Get total students
            const stdRes = await fetch(`${API_BASE}/students`);
            const students = await stdRes.json();
            statTotal.innerText = students.length;

            // Get attendance
            const attRes = await fetch(`${API_BASE}/attendance`);
            attendanceData = await attRes.json();
            
            // Calculate today's presents
            const todayStr = new Date().toISOString().split('T')[0];
            // Since periods can have multiple marks per student per day, 
            // 'Present Today' counts unique students marked today.
            const todayAttendance = attendanceData.filter(a => a.timestamp.startsWith(todayStr));
            const uniquePresents = new Set(todayAttendance.map(a => a.student_id || a.roll_number)).size;
            statPresent.innerText = uniquePresents;

            setupPeriodFilters();
            renderTable();
        } catch (err) {
            console.error('Failed to load dashboard', err);
        }
    }

    function setupPeriodFilters() {
        const today = new Date().getDay(); // 0-6
        let periods = [];
        
        if (today >= 1 && today <= 4) {
            periods = [1, 2, 3, 5, 6, 7]; // Mon-Thu doesn't have 4th hr
        } else if (today === 5) {
            periods = [1, 2, 3, 4, 5, 6, 7]; // Fri has all
        }

        // Keep "All" button, replace others
        periodFiltersContainer.innerHTML = '<button class="neon-btn small filter-btn active" data-period="all">All</button>';
        
        periods.forEach(p => {
            const btn = document.createElement('button');
            btn.className = `neon-btn small filter-btn`;
            btn.dataset.period = p;
            btn.innerText = `Hour ${p}`;
            periodFiltersContainer.appendChild(btn);
        });

        // Add Listeners
        document.querySelectorAll('.filter-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
                e.target.classList.add('active');
                currentPeriodFilter = e.target.dataset.period;
                renderTable();
            });
        });
    }

    function renderTable() {
        attendanceTbody.innerHTML = '';
        
        // Filter Data
        const filteredData = currentPeriodFilter === 'all' 
            ? attendanceData 
            : attendanceData.filter(row => row.period.toString() === currentPeriodFilter);

        filteredData.forEach(row => {
            const d = new Date(row.timestamp);
            const dateStr = d.toLocaleDateString();
            const timeStr = d.toLocaleTimeString();
            
            const statusClass = row.status === 'Late' ? 'status-late' : 'status-present';

            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${dateStr}</td>
                <td>${timeStr}</td>
                <td><strong>${row.period}</strong></td>
                <td>${row.name}</td>
                <td>${row.roll_number}</td>
                <td><span class="${statusClass}">${row.status}</span></td>
            `;
            attendanceTbody.appendChild(tr);
        });
    }

    // Export to Excel / CSV
    document.getElementById('btn-export').addEventListener('click', () => {
        if (attendanceData.length === 0) return alert('No data to export.');
        
        let csvContent = "data:text/csv;charset=utf-8,";
        csvContent += "Date,Time,Period,Name,Roll Number,Status\n";
        
        // Export only currently filtered data
        const filteredData = currentPeriodFilter === 'all' 
            ? attendanceData 
            : attendanceData.filter(row => row.period.toString() === currentPeriodFilter);

        filteredData.forEach(row => {
            const d = new Date(row.timestamp);
            const dateStr = d.toLocaleDateString();
            const timeStr = d.toLocaleTimeString();
            csvContent += `${dateStr},${timeStr},${row.period},${row.name},${row.roll_number},${row.status}\n`;
        });

        const encodedUri = encodeURI(csvContent);
        const link = document.createElement("a");
        link.setAttribute("href", encodedUri);
        link.setAttribute("download", "attendance_report.csv");
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    });

});
