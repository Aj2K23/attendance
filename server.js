const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Initialize SQLite Database
const dbPath = path.join(__dirname, 'database.sqlite');
const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Error opening database', err.message);
    } else {
        console.log('Connected to the SQLite database.');
        
        // Create tables if they do not exist
        db.run(`CREATE TABLE IF NOT EXISTS students (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            roll_number TEXT NOT NULL UNIQUE,
            descriptor_json TEXT NOT NULL
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS attendance (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            student_id INTEGER NOT NULL,
            timestamp TEXT NOT NULL,
            period INTEGER NOT NULL,
            status TEXT NOT NULL,
            FOREIGN KEY (student_id) REFERENCES students(id)
        )`);
    }
});

// Helper function to get current IST time string
function getISTDateString() {
    const date = new Date();
    // converting to IST (UTC + 5:30)
    const istOffset = 5.5 * 60 * 60 * 1000;
    const istDate = new Date(date.getTime() + istOffset);
    return istDate.toISOString();
}

// APIs

// 1. Register a student with face descriptor
app.post('/api/students/register', (req, res) => {
    const { name, roll_number, descriptor_json } = req.body;
    
    if (!name || !roll_number || !descriptor_json) {
        return res.status(400).json({ error: 'Name, roll_number, and descriptor_json are required.' });
    }

    const sql = `INSERT INTO students (name, roll_number, descriptor_json) VALUES (?, ?, ?)`;
    db.run(sql, [name, roll_number, descriptor_json], function(err) {
        if (err) {
            console.error(err);
            if (err.message.includes('UNIQUE constraint failed')) {
                return res.status(400).json({ error: 'Roll number already exists.' });
            }
            return res.status(500).json({ error: 'Failed to register student.' });
        }
        res.status(201).json({ id: this.lastID, name, roll_number });
    });
});

// 2. Get all registered students
app.get('/api/students', (req, res) => {
    db.all(`SELECT * FROM students`, [], (err, rows) => {
        if (err) {
            return res.status(500).json({ error: 'Failed to fetch students.' });
        }
        res.json(rows);
    });
});

// Helper function to get current period and status based on IST Time
function getCurrentPeriodInfo(istDate) {
    const day = istDate.getDay(); // 0(Sun) - 6(Sat)
    const hours = istDate.getHours();
    const mins = istDate.getMinutes();
    const timeInMins = hours * 60 + mins;

    // Define schedule based on day
    let schedule = [];
    if (day >= 1 && day <= 4) {
        // Monday (1) to Thursday (4)
        schedule = [
            { period: 1, start: 8 * 60 + 50, end: 9 * 60 + 40 },   // 8:50 AM - 9:40 AM
            { period: 2, start: 9 * 60 + 40, end: 10 * 60 + 30 },  // 9:40 AM - 10:30 AM
            { period: 3, start: 10 * 60 + 50, end: 11 * 60 + 40 }, // 10:50 AM - 11:40 AM
            { period: 5, start: 13 * 60 + 30, end: 14 * 60 + 20 }, // 1:30 PM - 2:20 PM
            { period: 6, start: 14 * 60 + 20, end: 15 * 60 + 10 }, // 2:20 PM - 3:10 PM
            { period: 7, start: 15 * 60 + 20, end: 16 * 60 + 10 }  // 3:20 PM - 4:10 PM
        ];
    } else if (day === 5) {
        // Friday (5)
        schedule = [
            { period: 1, start: 8 * 60 + 50, end: 9 * 60 + 40 },   // 8:50 AM - 9:40 AM
            { period: 2, start: 9 * 60 + 40, end: 10 * 60 + 30 },  // 9:40 AM - 10:30 AM
            { period: 3, start: 10 * 60 + 50, end: 11 * 60 + 40 }, // 10:50 AM - 11:40 AM
            { period: 4, start: 11 * 60 + 40, end: 12 * 60 + 30 }, // 11:40 AM - 12:30 PM
            { period: 5, start: 14 * 60 + 0, end: 14 * 60 + 50 },  // 2:00 PM - 2:50 PM
            { period: 6, start: 14 * 60 + 50, end: 15 * 60 + 40 }, // 2:50 PM - 3:40 PM
            { period: 7, start: 15 * 60 + 40, end: 16 * 60 + 30 }  // 3:40 PM - 4:30 PM
        ];
    } else {
        // Weekend (no classes)
        return null;
    }

    // Find if current time is within any period
    for (let slot of schedule) {
        if (timeInMins >= slot.start && timeInMins <= slot.end) {
            const minutesLate = timeInMins - slot.start;
            return {
                period: slot.period,
                status: minutesLate > 5 ? 'Late' : 'Present'
            };
        }
    }
    
    return null; // Not currently in a period
}

// 3. Mark attendance
app.post('/api/attendance', (req, res) => {
    const { student_id } = req.body;

    if (!student_id) {
        return res.status(400).json({ error: 'Student ID is required.' });
    }

    const currentIST = getISTDateString();
    const istDate = new Date(currentIST);
    
    // Determine Period and Status
    const periodInfo = getCurrentPeriodInfo(istDate);
    
    if (!periodInfo) {
        // Return 200 rather than Error so that UI skips gracefully outside of class hours
        return res.status(200).json({ message: 'Not currently within a class period.' });
    }

    const { period, status } = periodInfo;
    const todayIST = currentIST.split('T')[0];
    
    // Check if attendance already marked for this STUDENT in this PERIOD today
    db.get(`SELECT id FROM attendance WHERE student_id = ? AND timestamp LIKE ? AND period = ?`, [student_id, `${todayIST}%`, period], (err, row) => {
        if (err) {
            return res.status(500).json({ error: 'Database error.' });
        }
        if (row) {
            return res.status(200).json({ message: `Attendance already marked for Period ${period}.` });
        }

        const sql = `INSERT INTO attendance (student_id, timestamp, period, status) VALUES (?, ?, ?, ?)`;
        db.run(sql, [student_id, currentIST, period, status], function(err) {
            if (err) {
                return res.status(500).json({ error: 'Failed to mark attendance.' });
            }
            res.status(201).json({ message: 'Attendance marked successfully.', id: this.lastID, period, status });
        });
    });
});

// 4. Get attendance records with student details
app.get('/api/attendance', (req, res) => {
    const sql = `
        SELECT a.id, s.name, s.roll_number, a.timestamp, a.period, a.status 
        FROM attendance a
        JOIN students s ON a.student_id = s.id
        ORDER BY a.timestamp DESC
    `;
    db.all(sql, [], (err, rows) => {
        if (err) {
            return res.status(500).json({ error: 'Failed to fetch attendance.' });
        }
        res.json(rows);
    });
});

app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});
