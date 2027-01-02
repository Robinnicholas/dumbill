import type { Weekday } from "../lib/types.ts";
import type { Random } from "./random.ts";

// Invented people. First names and surnames are drawn from the same part of India, so
// the combinations read naturally. A surname listed twice is twice as common. No Indian
// mobile number starts with 5, so nothing here can reach a real person.

interface Region {
  weight: number;
  first: string;
  last: string;
}

const REGIONS: Region[] = [
  {
    weight: 38,
    first:
      "Aditya Ajay Anand Aravind Ashwin Bharath Dinesh Ganesh Girish Gopal Hari Karthik Kiran Madhav Mahesh Mohan Naveen Prakash Pranav Raghav Ramesh Sanjay Santosh Srinivas Suraj Vasudev Vignesh Vinay " +
      "Aishwarya Ambika Anusha Bhavya Chaitra Deepthi Gayathri Hema Indira Janaki Kavitha Keerthana Lavanya Malathi Meenakshi Nandita Pavithra Ramya Revathi Sangeetha Shruthi Sowmya Swathi Vani Vidya Yamini",
    last: "Kumar Kumar Kumar Reddy Reddy Rao Rao Nair Nair Iyer Menon Pillai Naidu Shetty Hegde Kamath Bhat Gowda Murthy Krishnan Subramanian Raman Prasad Acharya",
  },
  {
    weight: 19,
    first:
      "Abhijit Akshay Amol Aniket Kunal Nikhil Nilesh Omkar Prasad Rohan Sagar Siddharth Sudhir Tushar Viraj Yash " +
      "Aarti Ashwini Gauri Isha Jyoti Ketaki Madhuri Manasi Mrunal Namrata Pooja Rutuja Sayali Shital Shweta Vaishali",
    last: "Patil Patil Jadhav Jadhav Shinde Shinde Kulkarni Deshpande Joshi Gokhale Bhosale Chavan Sawant Pawar More Kadam",
  },
  {
    weight: 9,
    first: "Bhavesh Chirag Dhaval Ketan Harsh Jignesh Mihir Nirav Parth Vishal Dhara Foram Hetal Hiral Krupa Nidhi Payal Riddhi Tejal Urvi",
    last: "Patel Patel Patel Shah Shah Mehta Desai Solanki Parmar Trivedi Vyas Joshi",
  },
  {
    weight: 21,
    first:
      "Abhishek Alok Ankit Ashish Deepak Hemant Himanshu Lokesh Yogesh Mukul Neeraj Nitin Pankaj Prateek Rajat Sandeep Shubham Sumit Tarun Vikas " +
      "Akanksha Anjana Divya Garima Kajal Komal Megha Monika Neha Nidhi Pallavi Preeti Ritika Sakshi Shikha Simran Sonal Swati Tanya Vandana",
    last: "Sharma Sharma Sharma Singh Singh Singh Gupta Gupta Verma Verma Yadav Yadav Mishra Tiwari Pandey Saxena Agarwal Bansal Chauhan Rathore Srivastava Dubey Arora Bhatia",
  },
  {
    weight: 7,
    first: "Arshad Asif Danish Faisal Imtiaz Junaid Nadeem Rizwan Shakeel Tariq Wasim Zubair Ayesha Farah Hina Nazia Rukhsar Saba Shabnam Zoya",
    last: "Khan Khan Khan Sheikh Sheikh Ansari Qureshi Siddiqui Pathan Syed Kazi Hashmi",
  },
  {
    weight: 6,
    first: "Alwin Anish Clint Denzil Joel Kevin Melvin Nelson Roshan Ryan Anita Celine Diya Elsa Jenny Maria Merin Nisha Rhea Sharon",
    last: "Thomas George Varghese Fernandes Pinto Mathew Pereira Lobo Kurian Jacob",
  },
];

const POOLS = REGIONS.map((r) => ({ weight: r.weight, first: r.first.split(" "), last: r.last.split(" ") }));

/** Hands out people, never the same name or phone number twice. */
export function peopleFinder(rng: Random, taken: { name: string; phone: string }[]) {
  const names = new Set(taken.map((p) => p.name));
  const phones = new Set(taken.map((p) => p.phone));
  const byRegion = Object.fromEntries(POOLS.map((pool, i) => [i, pool.weight]));

  return (): { name: string; phone: string } => {
    let name: string;
    do {
      const pool = POOLS[Number(rng.weighted(byRegion))];
      name = `${rng.pick(pool.first)} ${rng.pick(pool.last)}`;
    } while (names.has(name));
    names.add(name);

    let phone: string;
    do {
      phone = `5${String(rng.whole(100_000_000, 999_999_999))}`;
    } while (phones.has(phone));
    phones.add(phone);
    return { name, phone };
  };
}

/** The days somebody plans to train, and how common each pattern is. Monday is in more of them than any other day. */
const ROUTINES: { weight: number; days: Weekday[] }[] = [
  { weight: 24, days: [1, 3, 5] },
  { weight: 17, days: [2, 4, 6] },
  { weight: 10, days: [1, 2, 4, 5] },
  { weight: 10, days: [1, 2, 3, 4, 5] },
  { weight: 13, days: [1, 2, 3, 4, 5, 6] },
  { weight: 8, days: [1, 3, 6] },
  { weight: 7, days: [1, 2, 4] },
  { weight: 3, days: [2, 3, 6] },
  { weight: 5, days: [2, 4, 0] },
  { weight: 5, days: [1, 3, 0] },
  { weight: 2, days: [1, 2, 3, 5] },
];

export function routine(rng: Random): Weekday[] {
  const choice = rng.weighted(Object.fromEntries(ROUTINES.map((r, i) => [i, r.weight])));
  return ROUTINES[Number(choice)].days;
}
